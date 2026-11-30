"""Opt-in SQL/RLS checks against a disposable LOCAL codemire_test_* database.

Never point these variables at the development/production Supabase project.
The suite refuses non-loopback hosts and databases without the test prefix.
"""
import hashlib
import os
import sys
import unittest
import uuid
from pathlib import Path
from urllib.parse import unquote, urlsplit
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ['APP_ENV'] = 'test'
os.environ['DATABASE_URL'] = 'postgresql://codemire_test:unit-placeholder@localhost:5432/postgres?sslmode=require'
os.environ['SECRET_KEY'] = 'unit-test-secret-that-is-stable-and-long-enough'

import psycopg
from psycopg.types.json import Jsonb
from utils import storage


URL_NAMES = {
    'admin': 'CODEMIRE_ISOLATION_ADMIN_URL',
    'development': 'CODEMIRE_ISOLATION_DEV_URL',
    'production': 'CODEMIRE_ISOLATION_PROD_URL',
    'test': 'CODEMIRE_ISOLATION_TEST_URL',
}


class PostgresIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        urls = {name: os.getenv(variable) for name, variable in URL_NAMES.items()}
        if not all(urls.values()):
            raise unittest.SkipTest('Local isolated Postgres role URLs are not configured.')
        parsed = {name: urlsplit(url) for name, url in urls.items()}
        databases = {part.path.strip('/') for part in parsed.values()}
        if (len(databases) != 1 or not next(iter(databases)).startswith('codemire_test_')
                or any(part.hostname not in {'localhost', '127.0.0.1', '::1'} for part in parsed.values())
                or any(part.port != 5432 for part in parsed.values())
                or any(unquote(parsed[env].username or '') != f'codemire_{env}'
                       for env in ('development', 'production', 'test'))):
            raise unittest.SkipTest('Integration URLs must name distinct roles in one local codemire_test_* database.')
        cls.urls = urls
        cls.marker = uuid.uuid4().hex[:20]
        cls.repository_id = hashlib.sha256(cls.marker.encode()).hexdigest()[:24]
        cls.snapshot_id = hashlib.sha256(('snapshot' + cls.marker).encode()).hexdigest()
        cls.commit = hashlib.sha1(cls.marker.encode()).hexdigest()
        cls.repo_url = f'https://github.com/codemire-test/{cls.marker}'
        cls.job_id = 'job-' + cls.marker
        cls.session_id = 'session-' + cls.marker
        cls._seed()

    @classmethod
    def _seed(cls):
        try:
            with psycopg.connect(cls.urls['admin']) as db:
                for env in ('development', 'production', 'test'):
                    db.execute('''INSERT INTO codemire.repositories
                        (environment, repository_id, canonical_url, latest_commit)
                        VALUES (%s, %s, %s, %s)''',
                        (env, cls.repository_id, cls.repo_url, cls.commit))
                    db.execute('''INSERT INTO codemire.snapshots
                        (environment, snapshot_id, repository_id, commit_sha, snapshot_path, git_path)
                        VALUES (%s, %s, %s, %s, %s, %s)''',
                        (env, cls.snapshot_id, cls.repository_id, cls.commit, '/tmp/test-snapshot', '/tmp/test-repo'))
                    db.execute('''INSERT INTO codemire.jobs (environment, job_id, status)
                        VALUES (%s, %s, 'queued')''', (env, cls.job_id))
                    db.execute('''INSERT INTO codemire.sessions
                        (environment, session_id, provider, profile, repositories, expires_at)
                        VALUES (%s, %s, 'github', %s, %s, now() + interval '1 hour')''',
                        (env, cls.session_id, Jsonb({'name': env}), Jsonb([])))
                    db.execute('''INSERT INTO codemire.scan_history
                        (environment, repository_id, snapshot_id, commit_sha,
                         file_count, dependency_count, cycle_count, violation_count, rules)
                        VALUES (%s, %s, %s, %s, 1, 0, 0, 0, %s)''',
                        (env, cls.repository_id, cls.snapshot_id, cls.commit, Jsonb([])))
        except psycopg.OperationalError:
            raise AssertionError('The isolated local Postgres database could not be reached.') from None

    @classmethod
    def tearDownClass(cls):
        with psycopg.connect(cls.urls['admin']) as db:
            db.execute('DELETE FROM codemire.scan_history WHERE repository_id=%s', (cls.repository_id,))
            db.execute('DELETE FROM codemire.sessions WHERE session_id=%s', (cls.session_id,))
            db.execute('DELETE FROM codemire.jobs WHERE job_id=%s', (cls.job_id,))
            db.execute('DELETE FROM codemire.snapshots WHERE snapshot_id=%s', (cls.snapshot_id,))
            db.execute('DELETE FROM codemire.repositories WHERE repository_id=%s', (cls.repository_id,))

    def test_each_runtime_role_sees_only_its_environment_in_every_table(self):
        targets = [('repositories', 'repository_id', self.repository_id),
                   ('snapshots', 'snapshot_id', self.snapshot_id),
                   ('jobs', 'job_id', self.job_id),
                   ('sessions', 'session_id', self.session_id),
                   ('scan_history', 'repository_id', self.repository_id)]
        for env in ('development', 'production', 'test'):
            with self.subTest(role=env), psycopg.connect(self.urls[env]) as db:
                self.assertEqual(db.execute('SELECT current_user').fetchone()[0], f'codemire_{env}')
                for table, key, value in targets:
                    # Only these fixed test identifiers become SQL identifiers.
                    rows = db.execute(f'SELECT environment FROM codemire.{table} WHERE {key}=%s',
                                      (value,)).fetchall()
                    self.assertEqual(rows, [(env,)])
                    for other in {'development', 'production', 'test'} - {env}:
                        self.assertEqual(db.execute(
                            f'SELECT environment FROM codemire.{table} WHERE {key}=%s AND environment=%s',
                            (value, other)).fetchall(), [])

    def test_cross_environment_updates_and_inserts_are_blocked(self):
        for env in ('development', 'production', 'test'):
            other = next(name for name in ('development', 'production', 'test') if name != env)
            with self.subTest(role=env), psycopg.connect(self.urls[env]) as db:
                updates = [
                    ('UPDATE codemire.repositories SET latest_commit=latest_commit WHERE environment=%s AND repository_id=%s', self.repository_id),
                    ('UPDATE codemire.snapshots SET snapshot_path=snapshot_path WHERE environment=%s AND snapshot_id=%s', self.snapshot_id),
                    ('UPDATE codemire.jobs SET status=status WHERE environment=%s AND job_id=%s', self.job_id),
                    ('UPDATE codemire.sessions SET provider=provider WHERE environment=%s AND session_id=%s', self.session_id),
                ]
                for sql, key in updates:
                    self.assertEqual(db.execute(sql, (other, key)).rowcount, 0)
                self.assertEqual(db.execute('''DELETE FROM codemire.scan_history
                    WHERE environment=%s AND repository_id=%s''', (other, self.repository_id)).rowcount, 0)
                self.assertEqual(db.execute('''DELETE FROM codemire.sessions
                    WHERE environment=%s AND session_id=%s''', (other, self.session_id)).rowcount, 0)
                inserts = [
                    ('INSERT INTO codemire.repositories (environment, repository_id, canonical_url, latest_commit) VALUES (%s, %s, %s, %s)',
                     (other, hashlib.sha256(uuid.uuid4().bytes).hexdigest()[:24],
                      self.repo_url + '-forbidden', self.commit)),
                    ('INSERT INTO codemire.snapshots (environment, snapshot_id, repository_id, commit_sha, snapshot_path, git_path) VALUES (%s, %s, %s, %s, %s, %s)',
                     (other, hashlib.sha256(uuid.uuid4().bytes).hexdigest(), self.repository_id,
                      self.commit, '/tmp/forbidden', '/tmp/forbidden')),
                    ('INSERT INTO codemire.jobs (environment, job_id, status) VALUES (%s, %s, %s)',
                     (other, 'forbidden-' + self.marker, 'queued')),
                    ('INSERT INTO codemire.sessions (environment, session_id, provider, profile, repositories, expires_at) VALUES (%s, %s, %s, %s, %s, now())',
                     (other, 'forbidden-' + self.marker, 'github', Jsonb({}), Jsonb([]))),
                    ('INSERT INTO codemire.scan_history (environment, repository_id, snapshot_id, commit_sha, file_count, dependency_count, cycle_count, violation_count, rules) VALUES (%s, %s, %s, %s, 0, 0, 0, 0, %s)',
                     (other, self.repository_id, self.snapshot_id, self.commit, Jsonb([]))),
                ]
                for sql, values in inserts:
                    with self.assertRaises(psycopg.Error):
                        with db.transaction():
                            db.execute(sql, values)

    def test_real_crud_json_foreign_key_and_scan_dedup(self):
        with patch.object(storage, 'APP_ENV', 'test'), patch.object(storage, 'DATABASE_URL', self.urls['test']):
            self.assertEqual(storage.load('repository', self.repository_id)['url'], self.repo_url)
            payload = {'commit': self.commit, 'files': [{'path': 'src/app.py'}]}
            storage.save('job', self.job_id, dict(status='complete', result=payload, created=1.0))
            self.assertEqual(storage.load('job', self.job_id)['result'], payload)
            storage.save('session', self.session_id, dict(provider='github', profile={'name': 'Test'},
                                                          repos=[{'name': 'demo'}], expires=4102444800.0))
            self.assertEqual(storage.load('session', self.session_id)['repos'], [{'name': 'demo'}])
            storage.save('session', self.session_id, dict(provider='github', profile={'name': 'Test'},
                                                          repos=[], expires=1.0))
            self.assertIsNone(storage.load('session', self.session_id))
            report = dict(repo_url=self.repo_url, snapshot_id=self.snapshot_id, commit=self.commit,
                          total_files=1, total_dependencies=0,
                          circular_dependencies=[], architecture_violations=[])
            storage.record_scan(report, [{'name': 'test'}])
            storage.record_scan(report, [{'name': 'test'}])
            self.assertEqual(len(storage.scan_history(self.repo_url)), 2)  # seeded row + one new measurement
            with self.assertRaises(psycopg.errors.ForeignKeyViolation):
                with storage.database() as db:
                    db.execute('''INSERT INTO codemire.snapshots
                        (environment, snapshot_id, repository_id, commit_sha, snapshot_path, git_path)
                        VALUES ('test', %s, %s, %s, '/tmp/missing', '/tmp/missing')''',
                        (hashlib.sha256(uuid.uuid4().bytes).hexdigest(), 'f'*24, self.commit))


if __name__ == '__main__': unittest.main()
