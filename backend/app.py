import os
import secrets
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from config import APP_ENV, JOB_WORKERS, JOB_CAPACITY, JOB_TIMEOUT, positive_int, GIT_DEPTH
from pathlib import Path
from flask import Flask, request, jsonify, redirect
from flask_cors import CORS
from werkzeug.exceptions import HTTPException
from utils import auth
from utils.storage import acquire, get_snapshot, model_for, save, load, session_key, database
from utils.analysis import analyze, DEFAULT_RULES, LIMITATIONS
from utils.compatibility import analyze_compatibility
from utils.dead_code import analyze_dead_code
from utils.git_diff import get_git_changes
from utils.chat import ask_code
from utils.repository_config import validate_rules

app = Flask(__name__)
production = APP_ENV == 'production'
app.config.update(SECRET_KEY=session_key(), MAX_CONTENT_LENGTH=positive_int("MAX_REQUEST_BYTES", 64000), SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=production, SESSION_COOKIE_SAMESITE='None' if production else 'Lax')
ORIGINS = {o.strip().rstrip('/') for o in os.getenv('CORS_ORIGINS', auth.FRONTEND_URL).split(',') if o.strip()}
CORS(app, origins=list(ORIGINS), supports_credentials=True)
pool = ThreadPoolExecutor(max_workers=JOB_WORKERS)
slots = threading.BoundedSemaphore(JOB_CAPACITY)

@app.before_request
def check_origin():
    if request.method == 'POST' and not request.is_json:
        return jsonify(error='Content-Type must be application/json.'), 415
    if request.method == 'POST' and request.headers.get('Origin') and request.headers['Origin'] not in ORIGINS:
        return jsonify(error='Origin is not allowed.'), 403

@app.errorhandler(Exception)
def error(exc):
    if isinstance(exc, HTTPException): return jsonify(error=exc.description), exc.code
    if isinstance(exc, ValueError): return jsonify(error=str(exc)), 400
    app.logger.exception('Request failed')
    return jsonify(error='The operation failed. Check the server log and configured services.'), 500

def payload():
    data = request.get_json(silent=True)
    if not isinstance(data, dict): raise ValueError('Expected a JSON object.')
    return data

def rules_from(data):
    return validate_rules(data.get('rules', DEFAULT_RULES))

@app.get('/health')
def health():
    with database() as db:
        db.execute('SELECT 1 FROM codemire.repositories LIMIT 1')
    return jsonify(status='ok')

@app.get('/capabilities')
def capabilities():
    from utils.gemini import GEMINI_AVAILABLE
    return jsonify(languages=['Python', 'JavaScript', 'TypeScript'], ai_available=GEMINI_AVAILABLE, default_rules=DEFAULT_RULES, limitations=LIMITATIONS, git_depth=GIT_DEPTH)

@app.get('/auth/<provider>/login')
def login(provider): return redirect(auth.login_url(provider))

@app.get('/auth/<provider>/callback')
def callback(provider):
    auth.callback(provider, request.args.get('code'), request.args.get('state'))
    return redirect(auth.FRONTEND_URL)

@app.get('/auth/me')
def me(): return jsonify(auth.current_user())

@app.post('/auth/logout')
def logout(): auth.logout(); return jsonify(success=True)

@app.post('/analyze')
def analyze_repo():
    data = payload(); rules = rules_from(data)
    if not slots.acquire(blocking=False): return jsonify(error='Analysis capacity is full.'), 429
    try:
        info = acquire(data.get('repo_url', ''), refresh=True)
        return jsonify(analyze(info, rules))
    finally: slots.release()

@app.post('/jobs')
def start_job():
    from utils.storage import canonical_url
    data = payload(); url = canonical_url(data.get('repo_url', '')); rules = rules_from(data)
    if not slots.acquire(blocking=False): return jsonify(error='Analysis queue is full. Try again shortly.'), 429
    key = secrets.token_urlsafe(24)
    try:
        save('job', key, dict(status='queued', stage="queued", message='Waiting for analysis', created=time.time()))
    except Exception:
        slots.release()
        raise
    def work():
        try:
            save('job', key, dict(status='running', stage="fetching", message='Fetching bounded repository history', created=time.time()))
            info = acquire(url, refresh=True)
            save('job', key, dict(status='running', stage="analyzing", message='Resolving dependencies and checking architecture', created=time.time()))
            result = analyze(info, rules)
            save('job', key, dict(status='complete', stage="complete", result=result, created=time.time()))
        except Exception as exc:
            app.logger.exception('Analysis job failed')
            save('job', key, dict(status='failed', error=str(exc) if isinstance(exc, ValueError) else 'Analysis failed. Check server logs.', created=time.time()))
        finally: slots.release()
    try:
        pool.submit(work)
    except Exception:
        slots.release()
        save('job', key, dict(status='failed', error='Worker unavailable. Retry shortly.', created=time.time()))
        raise
    return jsonify(job_id=key), 202

@app.get('/jobs/<key>')
def get_job(key):
    job = load('job', key)
    if not job: return jsonify(error='Job not found.'), 404
    if job['status'] in {'queued', 'running'} and time.time() - job['created'] > JOB_TIMEOUT:
        job.update(status='failed', error='Analysis timed out or the server restarted. Submit the repository again.')
        save('job', key, job)
    return jsonify(job)

@app.post('/compatibility')
def compatibility(): return jsonify(analyze_compatibility(get_snapshot(payload())['path']))

@app.post('/dead-code')
def dead_code(): return jsonify(analyze_dead_code(model_for(get_snapshot(payload())['path'])))

@app.post('/scan-history')
def history():
    from utils.storage import scan_history
    return jsonify(scans=scan_history(payload().get('repo_url', '')))

@app.post('/ownership')
def ownership():
    from utils.ownership import analyze_ownership
    return jsonify(analyze_ownership(get_snapshot(payload())))

@app.post('/changes')
def changes():
    data = payload(); return jsonify(get_git_changes(get_snapshot(data), data.get('base'), data.get('target'), rules_from(data)))

@app.post('/impact')
def impact():
    data = payload(); info = get_snapshot(data); model = model_for(info['path']); file = data.get('file')
    if not isinstance(file, str) or file not in model.by_path: raise ValueError('Select a file from the analyzed snapshot.')
    return jsonify(file=file, commit=info['commit'], impacts=model.impact({file}), limitations=LIMITATIONS)

@app.post('/architecture-rules')
def architecture_rules():
    data = payload(); info = get_snapshot(data)
    return jsonify(violations=model_for(info['path']).rule_violations(rules_from(data)), commit=info['commit'])

@app.post('/ask')
def ask():
    data = payload(); question = data.get('question', '')
    if not isinstance(question, str) or not 1 <= len(question.strip()) <= 4000: raise ValueError('Question must contain 1â€“4000 characters.')
    mode = data.get('retrieval_mode', 'graph')
    if mode not in {'keyword', 'graph'}: raise ValueError('Invalid retrieval mode.')
    if not isinstance(data.get('history', []), list): raise ValueError('History must be a list.')
    info = get_snapshot(data)
    return jsonify(ask_code(question, model_for(info['path']), info, mode, data.get('history')))

@app.post('/file-content')
def file_content():
    data = payload(); info = get_snapshot(data); root = Path(info['path']).resolve(); path = data.get('file_path', '')
    if not isinstance(path, str): raise ValueError('Invalid file path.')
    target = (root / path).resolve()
    if not target.is_relative_to(root) or path not in model_for(info['path']).by_path: return jsonify(error='File is outside the indexed snapshot.'), 403
    if not target.is_file(): return jsonify(error='File not found.'), 404
    return jsonify(content=target.read_text(encoding='utf-8', errors='replace'), commit=info['commit'])

if __name__ == '__main__':
    app.run(host=os.getenv('HOST', '127.0.0.1'), port=int(os.getenv('PORT', '5000')), debug=False)
