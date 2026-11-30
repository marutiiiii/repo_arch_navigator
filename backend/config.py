"""Validated deployment settings. Defaults are limits, never analysis results."""
import os
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name('.env'))

ALLOWED_ENVS = {'development', 'production', 'test'}


def database_settings(environ=None):
    """Validate the runtime identity without ever including credentials in errors."""
    env = os.environ if environ is None else environ
    app_env = env.get('APP_ENV', '')
    if app_env not in ALLOWED_ENVS:
        raise ValueError('APP_ENV must be development, production, or test.')
    dsn = env.get('DATABASE_URL', '')
    if not dsn:
        raise ValueError('DATABASE_URL is required.')
    try:
        parsed = urlsplit(dsn)
        options = parse_qs(parsed.query, strict_parsing=True)
        role = f'codemire_{app_env}'
        username = unquote(parsed.username or '')
        host = (parsed.hostname or '').lower()
        if (parsed.scheme not in {'postgresql', 'postgres'} or not parsed.password
                or not host or not parsed.path.strip('/') or parsed.port != 5432
                or username not in {role} and not username.startswith(role + '.')
                or options.get('sslmode') not in (['require'], ['verify-ca'], ['verify-full'])):
            raise ValueError
        if app_env != 'test':
            pooled = host.endswith('.pooler.supabase.com')
            direct = host.startswith('db.') and host.endswith('.supabase.co')
            if not (pooled or direct):
                raise ValueError
            if pooled and username == role:
                raise ValueError
            if direct and username != role:
                raise ValueError
    except (ValueError, TypeError) as exc:
        raise ValueError('DATABASE_URL must be a TLS PostgreSQL URL on port 5432 using the matching APP_ENV role.') from None
    return app_env, dsn


APP_ENV, DATABASE_URL = database_settings()


def session_secret(environ=None):
    env = os.environ if environ is None else environ
    value = env.get('SECRET_KEY', '')
    if len(value) < 32:
        raise ValueError('SECRET_KEY must be a stable backend-only value of at least 32 characters.')
    return value


SECRET_KEY = session_secret()

def positive_int(name, default):
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError as exc:
        raise ValueError(f'{name} must be a positive integer.') from exc
    if value < 1: raise ValueError(f'{name} must be a positive integer.')
    return value

GIT_DEPTH = positive_int('GIT_DEPTH', 100)
GIT_TIMEOUT = positive_int('GIT_TIMEOUT', 90)
PARSER_TIMEOUT = positive_int('PARSER_TIMEOUT', 60)
MAX_FILES = positive_int('MAX_FILES', 5000)
MAX_FILE_BYTES = positive_int('MAX_FILE_BYTES', 512000)
CACHE_MODELS = positive_int('CACHE_MODELS', 12)
JOB_WORKERS = positive_int('JOB_WORKERS', 2)
JOB_CAPACITY = positive_int('JOB_CAPACITY', 4)
JOB_TIMEOUT = positive_int('JOB_TIMEOUT', 300)
CHUNK_LINES = positive_int('CHUNK_LINES', 60)
CONTEXT_CHARS = positive_int('CONTEXT_CHARS', 14000)
RETRIEVAL_SEEDS = positive_int('RETRIEVAL_SEEDS', 3)
RETRIEVAL_CHUNKS = positive_int('RETRIEVAL_CHUNKS', 8)
IMPORT_MEDIUM_THRESHOLD = positive_int('IMPORT_MEDIUM_THRESHOLD', 2)
IMPORT_HIGH_THRESHOLD = positive_int('IMPORT_HIGH_THRESHOLD', 5)
if IMPORT_HIGH_THRESHOLD < IMPORT_MEDIUM_THRESHOLD:
    raise ValueError('IMPORT_HIGH_THRESHOLD must be >= IMPORT_MEDIUM_THRESHOLD.')
