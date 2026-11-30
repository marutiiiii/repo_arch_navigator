"""OAuth state validation and server-side, per-browser sessions. Tokens are not persisted."""
import os
import secrets
import time
from urllib.parse import urlencode
import requests
from flask import session
from utils.storage import save, load, delete

FRONTEND_URL = os.getenv('FRONTEND_URL', 'http://localhost:8080').rstrip('/')
API_URL = os.getenv('API_URL', 'http://localhost:5000').rstrip('/')

def login_url(provider):
    if provider not in {'github', 'google'}: raise ValueError('Unsupported OAuth provider.')
    client = os.getenv(provider.upper() + '_CLIENT_ID')
    if not client: raise ValueError(f'{provider.title()} login is not configured. You can analyze public repositories without signing in.')
    state = secrets.token_urlsafe(32)
    session['oauth'] = dict(state=state, provider=provider, created=time.time())
    params = dict(client_id=client, state=state, redirect_uri=f'{API_URL}/auth/{provider}/callback')
    if provider == 'github':
        params['scope'] = 'read:user'
        return 'https://github.com/login/oauth/authorize?' + urlencode(params)
    params.update(response_type='code', scope='openid email profile')
    return 'https://accounts.google.com/o/oauth2/v2/auth?' + urlencode(params)

def callback(provider, code, state):
    pending = session.pop('oauth', None)
    if not pending or pending['provider'] != provider or time.time() - pending['created'] > 600 or not isinstance(state, str) or not secrets.compare_digest(state, pending['state']):
        raise ValueError('OAuth state is invalid or expired. Start sign-in again.')
    if not code: raise ValueError('OAuth authorization was declined.')
    token_url = 'https://github.com/login/oauth/access_token' if provider == 'github' else 'https://oauth2.googleapis.com/token'
    response = requests.post(token_url, data=dict(client_id=os.getenv(provider.upper() + '_CLIENT_ID'), client_secret=os.getenv(provider.upper() + '_CLIENT_SECRET'),
        code=code, redirect_uri=f'{API_URL}/auth/{provider}/callback', grant_type='authorization_code'), headers={'Accept': 'application/json'}, timeout=20)
    response.raise_for_status(); token = response.json().get('access_token')
    if not token: raise ValueError('OAuth token exchange failed.')
    headers = {'Authorization': f'Bearer {token}', 'Accept': 'application/json'}
    url = 'https://api.github.com/user' if provider == 'github' else 'https://openidconnect.googleapis.com/v1/userinfo'
    response = requests.get(url, headers=headers, timeout=20); response.raise_for_status(); profile = response.json()
    repos = []
    if provider == 'github':
        response = requests.get('https://api.github.com/user/repos', params={'sort': 'updated', 'per_page': 100, 'visibility': 'public'}, headers=headers, timeout=20)
        response.raise_for_status()
        repos = [{k: r.get(k) for k in ('name', 'full_name', 'html_url', 'description', 'updated_at', 'language')} for r in response.json() if not r.get('private')]
    logout()
    sid = secrets.token_urlsafe(32); session['sid'] = sid
    save('session', sid, dict(logged_in=True, provider=provider, profile=dict(name=profile.get('name') or profile.get('login'), username=profile.get('login') or profile.get('email'), avatar_url=profile.get('avatar_url') or profile.get('picture')), repos=repos, expires=time.time() + 86400))

def current_user():
    user = load('session', session['sid']) if session.get('sid') else None
    if user and user['expires'] > time.time(): return {k: user[k] for k in ('logged_in', 'provider', 'profile', 'repos')}
    return dict(logged_in=False, provider=None, profile=None, repos=[])

def logout():
    sid = session.pop('sid', None)
    if sid: delete('session', sid)
    session.pop('oauth', None)
