"""Fast storage contract checks; no network or live database is used."""
import os
import sys
import tempfile
import time
import unittest
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ['APP_ENV'] = 'test'
os.environ['DATABASE_URL'] = 'postgresql://codemire_test:unit-placeholder@localhost:5432/postgres?sslmode=require'
os.environ['SECRET_KEY'] = 'unit-test-secret-that-is-stable-and-long-enough'

from config import database_settings, session_secret
from utils import storage


class FakeDatabase:
    def __init__(self, results=()):
        self.results = list(results)
        self.calls = []
        self.answer = None

    def execute(self, sql, params=()):
        self.calls.append((sql, params))
        self.answer = self.results.pop(0) if self.results else None
        return self

    def fetchone(self):
        return self.answer

    def fetchall(self):
        return self.answer or []


@contextmanager
def use_fake(db):
    yield db


class ConfigurationTests(unittest.TestCase):
    def test_missing_invalid_and_wrong_role_configuration_fails_without_secrets(self):
        cases = [
            {},
            {'APP_ENV': 'staging', 'DATABASE_URL': 'anything'},
            {'APP_ENV': 'production'},
            {'APP_ENV': 'production', 'DATABASE_URL': 'postgresql://codemire_development:password@db.project.supabase.co:5432/postgres?sslmode=require'},
            {'APP_ENV': 'development', 'DATABASE_URL': 'postgresql://codemire_development:password@db.project.supabase.co:5432/postgres?sslmode=disable'},
            {'APP_ENV': 'production', 'DATABASE_URL': 'postgresql://codemire_production.project:password@pooler.supabase.com:6543/postgres?sslmode=require'},
        ]
        for values in cases:
            with self.subTest(values=sorted(values)), self.assertRaises(ValueError) as raised:
                database_settings(values)
            self.assertNotIn('password', str(raised.exception))
        valid = 'postgresql://codemire_production.project:password@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=require'
        self.assertEqual(database_settings({'APP_ENV': 'production', 'DATABASE_URL': valid}), ('production', valid))
        with self.assertRaises(ValueError): session_secret({})


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        active = patch.object(storage, 'database', lambda: use_fake(self.db))
        active.start(); self.addCleanup(active.stop)

    def test_known_types_and_parameterized_repository_upsert(self):
        with self.assertRaises(ValueError): storage.save('config', 'secret', 'forbidden')
        with self.assertRaises(ValueError): storage.load('scan_history', 'x')
        with self.assertRaises(ValueError): storage.delete('job', 'x')
        storage.save('repository', 'a'*24, {'url': 'https://github.com/a/b', 'commit': 'b'*40})
        sql, args = self.db.calls[-1]
        self.assertIn('ON CONFLICT (environment, repository_id)', sql)
        self.assertIn('canonical_url=EXCLUDED.canonical_url', sql)
        self.assertEqual(args, ('test', 'a'*24, 'https://github.com/a/b', 'b'*40))

    def test_snapshot_foreign_key_fields_and_round_trip(self):
        data = dict(id='a'*64, repo_url='https://github.com/a/b', commit='b'*40,
                    path='/tmp/snapshot', git_path='/tmp/repo', created_at=100.0)
        storage.save('snapshot', data['id'], data)
        self.assertEqual(len(self.db.calls), 2)
        self.assertIn('ON CONFLICT (environment, repository_id) DO NOTHING', self.db.calls[0][0])
        self.assertEqual(self.db.calls[1][1][0], 'test')
        self.assertEqual(self.db.calls[1][1][1], data['id'])
        self.assertEqual(self.db.calls[1][1][2], storage._repository_id(data['repo_url']))
        self.db.results = [dict(snapshot_id=data['id'], canonical_url=data['repo_url'],
                                commit_sha=data['commit'], snapshot_path=data['path'],
                                git_path=data['git_path'], created_at=datetime.fromtimestamp(100, timezone.utc))]
        self.assertEqual(storage.load('snapshot', data['id']), data)

    def test_job_json_round_trip_and_session_expiry(self):
        payload = {'commit': 'b'*40, 'files': [{'path': 'a.py'}]}
        storage.save('job', 'job-id', dict(status='complete', stage='complete', result=payload, created=100.0))
        self.assertEqual(self.db.calls[-1][1][0:3], ('test', 'job-id', 'complete'))
        self.assertEqual(self.db.calls[-1][1][5].obj, payload)
        self.db.results = [dict(status='complete', stage='complete', message=None,
                                result=payload, error=None,
                                created_at=datetime.fromtimestamp(100, timezone.utc))]
        self.assertEqual(storage.load('job', 'job-id')['result'], payload)
        session = dict(provider='github', profile={'name': 'Alice'}, repos=[{'name': 'demo'}], expires=200.0)
        storage.save('session', 'session-id', session)
        self.assertEqual(self.db.calls[-1][1][3].obj, session['profile'])
        self.assertEqual(self.db.calls[-1][1][4].obj, session['repos'])
        self.db.results = [None, dict(provider='github', profile=session['profile'],
                                      repositories=session['repos'],
                                      expires_at=datetime.fromtimestamp(200, timezone.utc))]
        loaded = storage.load('session', 'session-id')
        self.assertTrue(loaded['logged_in'])
        self.assertEqual(loaded['repos'], session['repos'])
        self.db.results = [None, None]
        self.assertIsNone(storage.load('session', 'expired'))
        storage.delete('session', 'session-id')
        self.assertIn('DELETE FROM codemire.sessions', self.db.calls[-1][0])

    def test_scan_deduplication_and_trim_are_transactional(self):
        result = dict(repo_url='https://github.com/a/b', snapshot_id='a'*64,
                      commit='b'*40, total_files=2, total_dependencies=1,
                      circular_dependencies=[], architecture_violations=[])
        self.db.results = [{'repository_id': storage._repository_id(result['repo_url'])}, None]
        storage.record_scan(result, [])
        self.assertEqual(len(self.db.calls), 4)
        self.assertIn('FOR UPDATE', self.db.calls[0][0])
        self.assertIn('INSERT INTO codemire.scan_history', self.db.calls[2][0])
        self.assertIn('ORDER BY scanned_at DESC', self.db.calls[3][0])
        self.db.calls.clear()
        self.db.results = [
            {'repository_id': storage._repository_id(result['repo_url'])},
            dict(commit_sha='b'*40, file_count=2, dependency_count=1,
                 cycle_count=0, violation_count=0, rules=[]),
        ]
        storage.record_scan(result, [])
        self.assertEqual(len(self.db.calls), 2)
        self.db.results = [[dict(snapshot_id='a'*64, commit_sha='b'*40,
                                 scanned_at=datetime.fromtimestamp(100, timezone.utc),
                                 file_count=2, dependency_count=1, cycle_count=0,
                                 violation_count=0, rules=[])]]
        self.assertEqual(storage.scan_history(result['repo_url'])[0]['scanned_at'], 100.0)

    def test_health_checks_schema_and_missing_filesystem_cache_refetches(self):
        from app import app
        client = app.test_client()
        with patch('app.database', lambda: use_fake(self.db)):
            self.assertEqual(client.get('/health').json, {'status': 'ok'})
        self.assertIn('codemire.repositories', self.db.calls[-1][0])
        with tempfile.TemporaryDirectory() as temp, \
             patch.object(storage, 'ROOT', Path(temp)), \
             patch.object(storage, 'load', return_value={'commit': 'b'*40}), \
             patch.object(storage, 'save') as save_record, \
             patch.object(storage, 'git'), \
             patch.object(storage, 'fetch_bounded') as fetch, \
             patch.object(storage, 'resolve_commit', return_value='b'*40), \
             patch.object(storage, 'snapshot', return_value={'id': 'a'*64}):
            storage.acquire('https://github.com/a/b')
            fetch.assert_called_once()
            save_record.assert_called_once()


if __name__ == '__main__': unittest.main()
