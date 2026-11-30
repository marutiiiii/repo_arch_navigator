"""Bounded local Git cache with environment-scoped Postgres metadata."""
from datetime import datetime, timezone
import hashlib
import io
import os
import re
import subprocess
import threading
import time
import tarfile
from functools import lru_cache
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from utils.model import RepositoryModel
from config import APP_ENV, DATABASE_URL, SECRET_KEY, GIT_DEPTH, GIT_TIMEOUT, CACHE_MODELS, positive_int

ROOT = Path(os.getenv('NAVIGATOR_DATA_DIR', str(Path(__file__).resolve().parents[1] / '.navigator'))).resolve()
LOCK = threading.RLock()
MAX_BYTES = positive_int('MAX_REPO_BYTES', 104857600)
MAX_REPOS = positive_int('MAX_CACHED_REPOS', 8)
MAX_SNAPSHOTS = positive_int('MAX_CACHED_SNAPSHOTS', 24)

@contextmanager
def database():
    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=10,
                             application_name=f'codemire_{APP_ENV}') as db:
            identity = db.execute('SELECT current_user AS role').fetchone()['role']
            if identity != f'codemire_{APP_ENV}':
                raise RuntimeError('Database role does not match APP_ENV.')
            yield db
    except psycopg.OperationalError:
        raise RuntimeError('Database connection failed; check the backend database configuration.') from None


def _at(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc)


def _epoch(value):
    return value.timestamp()


def _repository_id(url):
    return hashlib.sha256(canonical_url(url).encode()).hexdigest()[:24]


_KINDS = {'repository', 'snapshot', 'job', 'session'}


def _known(kind):
    if kind not in _KINDS:
        raise ValueError('Unknown storage record type.')

def save(kind, key, data):
    _known(kind)
    with database() as db:
        if kind == 'repository':
            db.execute('''INSERT INTO codemire.repositories
                (environment, repository_id, canonical_url, latest_commit)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (environment, repository_id) DO UPDATE
                SET canonical_url=EXCLUDED.canonical_url, latest_commit=EXCLUDED.latest_commit,
                    updated_at=now()''', (APP_ENV, key, canonical_url(data['url']), data['commit']))
        elif kind == 'snapshot':
            url = canonical_url(data['repo_url'])
            repository_id = _repository_id(url)
            db.execute('''INSERT INTO codemire.repositories
                (environment, repository_id, canonical_url, latest_commit)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (environment, repository_id) DO NOTHING''',
                (APP_ENV, repository_id, url, data['commit']))
            db.execute('''INSERT INTO codemire.snapshots
                (environment, snapshot_id, repository_id, commit_sha, snapshot_path, git_path, created_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (environment, snapshot_id) DO UPDATE
                SET repository_id=EXCLUDED.repository_id, commit_sha=EXCLUDED.commit_sha,
                    snapshot_path=EXCLUDED.snapshot_path, git_path=EXCLUDED.git_path''',
                (APP_ENV, key, repository_id, data['commit'], data['path'],
                 data.get('git_path', ''), _at(data.get('created_at', time.time()))))
        elif kind == 'job':
            db.execute('''INSERT INTO codemire.jobs
                (environment, job_id, status, stage, message, result, error, created_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (environment, job_id) DO UPDATE
                SET status=EXCLUDED.status, stage=EXCLUDED.stage, message=EXCLUDED.message,
                    result=EXCLUDED.result, error=EXCLUDED.error, updated_at=now()''',
                (APP_ENV, key, data['status'], data.get('stage'), data.get('message'),
                 Jsonb(data['result']) if 'result' in data else None, data.get('error'),
                 _at(data.get('created', time.time()))))
        elif kind == 'session':
            db.execute('''INSERT INTO codemire.sessions
                (environment, session_id, provider, profile, repositories, expires_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (environment, session_id) DO UPDATE
                SET provider=EXCLUDED.provider, profile=EXCLUDED.profile,
                    repositories=EXCLUDED.repositories, expires_at=EXCLUDED.expires_at''',
                (APP_ENV, key, data['provider'], Jsonb(data['profile']),
                 Jsonb(data['repos']), _at(data['expires'])))

def load(kind, key):
    _known(kind)
    with database() as db:
        if kind == 'repository':
            row = db.execute('''SELECT canonical_url, latest_commit FROM codemire.repositories
                WHERE environment=%s AND repository_id=%s''', (APP_ENV, key)).fetchone()
            return dict(url=row['canonical_url'], commit=row['latest_commit']) if row else None
        if kind == 'snapshot':
            row = db.execute('''SELECT s.snapshot_id, r.canonical_url, s.commit_sha,
                s.snapshot_path, s.git_path, s.created_at
                FROM codemire.snapshots s JOIN codemire.repositories r
                ON r.environment=s.environment AND r.repository_id=s.repository_id
                WHERE s.environment=%s AND s.snapshot_id=%s''', (APP_ENV, key)).fetchone()
            return (dict(id=row['snapshot_id'], repo_url=row['canonical_url'],
                         commit=row['commit_sha'], path=row['snapshot_path'],
                         git_path=row['git_path'], created_at=_epoch(row['created_at']))
                    if row else None)
        if kind == 'job':
            row = db.execute('''SELECT status, stage, message, result, error, created_at
                FROM codemire.jobs WHERE environment=%s AND job_id=%s''', (APP_ENV, key)).fetchone()
            if not row: return None
            result = dict(status=row['status'], created=_epoch(row['created_at']))
            for name in ('stage', 'message', 'result', 'error'):
                if row[name] is not None: result[name] = row[name]
            return result
        db.execute('''DELETE FROM codemire.sessions
            WHERE environment=%s AND session_id=%s AND expires_at <= now()''', (APP_ENV, key))
        row = db.execute('''SELECT provider, profile, repositories, expires_at
            FROM codemire.sessions WHERE environment=%s AND session_id=%s''',
            (APP_ENV, key)).fetchone()
        return (dict(logged_in=True, provider=row['provider'], profile=row['profile'],
                     repos=row['repositories'], expires=_epoch(row['expires_at']))
                if row else None)

def delete(kind, key):
    _known(kind)
    if kind != 'session':
        raise ValueError('Only sessions can be deleted by the runtime.')
    with database() as db:
        db.execute('''DELETE FROM codemire.sessions
            WHERE environment=%s AND session_id=%s''', (APP_ENV, key))

def canonical_url(value):
    if not isinstance(value, str): raise ValueError('repo_url must be a string.')
    parsed = urlsplit(value.strip())
    if parsed.scheme != 'https' or parsed.netloc.lower() != 'github.com' or parsed.query or parsed.fragment:
        raise ValueError('Use a public repository URL: https://github.com/owner/repository')
    match = re.fullmatch(r'/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)/?', parsed.path)
    if not match or any(p in {'.', '..'} for p in match.groups()): raise ValueError('Invalid GitHub repository path.')
    owner, repo = match.groups(); repo = repo.removesuffix('.git')
    if not repo or repo in {'.', '..'}: raise ValueError('Invalid repository name.')
    return f'https://github.com/{owner}/{repo}'

def git(path, *args, binary=False):
    env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull)
    cmd = ['git', '-c', 'protocol.file.allow=never', '-c', 'protocol.ext.allow=never', '-c', 'http.followRedirects=false', '-c', 'core.hooksPath=' + os.devnull, '-C', str(path), *args]
    try:
        result = subprocess.run(cmd, capture_output=True, timeout=GIT_TIMEOUT, env=env, check=True)
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError(f'Git operation failed. Check the public URL and commit availability (fetch depth {GIT_DEPTH}).') from exc
    return result.stdout if binary else result.stdout.decode('utf-8', errors='replace').rstrip('\r\n')

def fetch_bounded(repo):
    """Monitor transfer time and on-disk bytes, including pack files in progress."""
    env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull)
    cmd = ['git', '-c', 'protocol.file.allow=never', '-c', 'protocol.ext.allow=never', '-c', 'http.followRedirects=false', '-c', 'core.hooksPath=' + os.devnull, '-C', str(repo), 'fetch', f'--depth={GIT_DEPTH}', '--no-tags', 'origin', 'HEAD']
    with open(os.devnull, 'wb') as sink:
        process = subprocess.Popen(cmd, stdout=sink, stderr=sink, env=env, start_new_session=os.name != 'nt')
        start = time.monotonic()
        try:
            while process.poll() is None:
                if time.monotonic() - start > GIT_TIMEOUT or _size(repo) > MAX_BYTES:
                    raise ValueError('Repository transfer exceeded its time or storage budget.')
                time.sleep(0.2)
            if process.returncode: raise ValueError('Could not fetch the public GitHub repository.')
        finally:
            if process.poll() is None:
                if os.name == 'nt': subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], stdout=sink, stderr=sink, check=False)
                else:
                    import signal
                    os.killpg(process.pid, signal.SIGKILL)
                process.wait()

def resolve_commit(repo, ref):
    if not isinstance(ref, str) or not re.fullmatch(r'[A-Za-z0-9_./~^{}-]{1,120}', ref) or ref.startswith('-'):
        raise ValueError('Invalid commit reference.')
    return git(repo, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}')

def _size(path):
    return sum(p.stat().st_size for p in path.rglob('*') if p.is_file() and not p.is_symlink())

def acquire(url, refresh=False):
    url = canonical_url(url); key = hashlib.sha256(url.encode()).hexdigest()[:24]
    with LOCK:
        repos = ROOT / 'repos'; repos.mkdir(parents=True, exist_ok=True)
        repo = repos / key
        created_repo = not repo.exists()
        if created_repo:
            if len(list(repos.iterdir())) >= MAX_REPOS: raise ValueError('Repository cache is full. Remove unused cache entries while the server is stopped.')
            repo.mkdir(); git(repo, 'init', '--bare'); git(repo, 'remote', 'add', 'origin', url + '.git')
        metadata = load('repository', key)
        if refresh or not metadata or created_repo:
            fetch_bounded(repo)
            if _size(repo) > MAX_BYTES: raise ValueError('Repository exceeds the configured storage limit.')
            sha = resolve_commit(repo, 'FETCH_HEAD')
            git(repo, 'update-ref', 'refs/heads/analyzed', sha)
            git(repo, 'symbolic-ref', 'HEAD', 'refs/heads/analyzed')
            save('repository', key, dict(url=url, commit=sha))
        else: sha = metadata['commit']
        return snapshot(url, repo, sha)

def snapshot(url, repo, commit):
    with LOCK:
        commit = resolve_commit(repo, commit); key = hashlib.sha256((url + commit).encode()).hexdigest()
        existing = load('snapshot', key)
        if existing and Path(existing['path']).is_dir(): return existing
        folder = ROOT / 'snapshots' / key; folder.parent.mkdir(parents=True, exist_ok=True)
        if len(list(folder.parent.iterdir())) >= MAX_SNAPSHOTS: raise ValueError('Snapshot cache is full. Remove unused cache entries while the server is stopped.')
        tree = git(repo, 'ls-tree', '-r', '-l', commit)
        sizes = [int(line.split('\t', 1)[0].split()[-1]) for line in tree.splitlines() if line.split('\t', 1)[0].split()[-1].isdigit()]
        if sum(sizes) > MAX_BYTES or len(sizes) > 20000: raise ValueError('Repository snapshot exceeds size or file-count limits.')
        archive = git(repo, 'archive', '--format=tar', commit, binary=True)
        folder.mkdir(parents=True, exist_ok=True)
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            for member in tar:
                target = (folder / member.name).resolve()
                if not target.is_relative_to(folder.resolve()): raise ValueError('Unsafe archive path.')
                if member.isfile():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with tar.extractfile(member) as source: target.write_bytes(source.read())
        info = dict(id=key, repo_url=url, commit=commit, path=str(folder), git_path=str(repo), created_at=time.time())
        save('snapshot', key, info); return info

def get_snapshot(data):
    if data.get('snapshot_id'):
        sid = data['snapshot_id']
        if not isinstance(sid, str) or not re.fullmatch('[a-f0-9]{64}', sid): raise ValueError('Invalid snapshot ID.')
        info = load('snapshot', sid)
        if not info or not Path(info['path']).is_dir(): raise ValueError('Snapshot expired. Analyze the repository again.')
        if data.get('repo_url') and canonical_url(data['repo_url']) != info['repo_url']: raise ValueError('Snapshot does not belong to this repository.')
        return info
    return acquire(data.get('repo_url', ''))

@lru_cache(maxsize=CACHE_MODELS)
def model_for(path): return RepositoryModel(path)

def session_key():
    return SECRET_KEY


def record_scan(result, rules):
    entry = dict(scanned_at=time.time(), commit=result['commit'], snapshot_id=result['snapshot_id'],
                 files=result['total_files'], dependencies=result['total_dependencies'],
                 cycles=len(result['circular_dependencies']), violations=len(result['architecture_violations']), rules=rules)
    repository_id = _repository_id(result['repo_url'])
    with database() as db:
        # The repository lock serializes latest-measurement checks across workers.
        row = db.execute('''SELECT repository_id FROM codemire.repositories
            WHERE environment=%s AND repository_id=%s FOR UPDATE''',
            (APP_ENV, repository_id)).fetchone()
        if not row:
            raise ValueError('Repository metadata is missing for this scan.')
        latest = db.execute('''SELECT commit_sha, file_count, dependency_count,
            cycle_count, violation_count, rules FROM codemire.scan_history
            WHERE environment=%s AND repository_id=%s
            ORDER BY scanned_at DESC, scan_id DESC LIMIT 1''',
            (APP_ENV, repository_id)).fetchone()
        if latest and (latest['commit_sha'], latest['file_count'], latest['dependency_count'],
                       latest['cycle_count'], latest['violation_count'], latest['rules']) == (
                       entry['commit'], entry['files'], entry['dependencies'], entry['cycles'],
                       entry['violations'], entry['rules']):
            return
        db.execute('''INSERT INTO codemire.scan_history
            (environment, repository_id, snapshot_id, commit_sha, scanned_at,
             file_count, dependency_count, cycle_count, violation_count, rules)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)''',
            (APP_ENV, repository_id, entry['snapshot_id'], entry['commit'],
             _at(entry['scanned_at']), entry['files'], entry['dependencies'],
             entry['cycles'], entry['violations'], Jsonb(entry['rules'])))
        db.execute('''DELETE FROM codemire.scan_history
            WHERE environment=%s AND repository_id=%s AND scan_id NOT IN (
                SELECT scan_id FROM codemire.scan_history
                WHERE environment=%s AND repository_id=%s
                ORDER BY scanned_at DESC, scan_id DESC LIMIT %s)''',
            (APP_ENV, repository_id, APP_ENV, repository_id,
             positive_int('MAX_SCAN_HISTORY', 100)))


def scan_history(url):
    repository_id = _repository_id(url)
    with database() as db:
        rows = db.execute('''SELECT snapshot_id, commit_sha, scanned_at,
            file_count, dependency_count, cycle_count, violation_count, rules
            FROM codemire.scan_history WHERE environment=%s AND repository_id=%s
            ORDER BY scanned_at, scan_id''', (APP_ENV, repository_id)).fetchall()
    return [dict(snapshot_id=row['snapshot_id'], commit=row['commit_sha'],
                 scanned_at=_epoch(row['scanned_at']), files=row['file_count'],
                 dependencies=row['dependency_count'], cycles=row['cycle_count'],
                 violations=row['violation_count'], rules=row['rules']) for row in rows]
