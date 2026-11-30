import json
import copy
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ['APP_ENV'] = 'test'
os.environ['DATABASE_URL'] = 'postgresql://codemire_test:unit-placeholder@localhost:5432/postgres?sslmode=require'
os.environ['SECRET_KEY'] = 'unit-test-secret-that-is-stable-and-long-enough'
from utils.model import RepositoryModel, discover
from utils.dead_code import analyze_dead_code
from utils.code_search import retrieve
from utils.compatibility import analyze_compatibility
from utils import storage
from utils.chat import ask_code

class FixtureCase(unittest.TestCase):
    def setUp(self):
        self.workspace = Path(__file__).resolve().parents[2]
        temp_root = self.workspace / 'backend' / 'tests' / '.tmp'
        temp_root.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=temp_root)
        self.root = Path(self.temp.name).resolve()
        assert self.root.is_relative_to(temp_root.resolve())
        self.addCleanup(self.temp.cleanup)
        self.storage_patch = patch.object(storage, 'ROOT', self.root / '.navigator')
        self.storage_patch.start(); self.addCleanup(self.storage_patch.stop)
        self.addCleanup(storage.model_for.cache_clear)
        # Analysis fixtures stay local. SQL behavior is exercised separately in
        # test_storage.py and the opt-in Postgres integration suite.
        self.records = {}
        self.scans = {}
        self.memory_lock = threading.RLock()
        def memory_save(kind, key, data):
            with self.memory_lock: self.records[(kind, key)] = copy.deepcopy(data)
        def memory_load(kind, key):
            with self.memory_lock: return copy.deepcopy(self.records.get((kind, key)))
        def memory_delete(kind, key):
            with self.memory_lock: self.records.pop((kind, key), None)
        def memory_record_scan(result, rules):
            entry = dict(scanned_at=time.time(), commit=result['commit'], snapshot_id=result['snapshot_id'],
                         files=result['total_files'], dependencies=result['total_dependencies'],
                         cycles=len(result['circular_dependencies']),
                         violations=len(result['architecture_violations']), rules=copy.deepcopy(rules))
            with self.memory_lock:
                rows = self.scans.setdefault(result['repo_url'], [])
                fields = ('commit', 'files', 'dependencies', 'cycles', 'violations', 'rules')
                if rows and all(rows[-1][field] == entry[field] for field in fields): return
                rows.append(entry)
                del rows[:-int(os.getenv('MAX_SCAN_HISTORY', '100'))]
        def memory_scan_history(url):
            with self.memory_lock: return copy.deepcopy(self.scans.get(storage.canonical_url(url), []))
        from utils import auth, analysis
        import app as app_module
        for module, names in ((storage, {'save': memory_save, 'load': memory_load,
                                         'delete': memory_delete, 'record_scan': memory_record_scan,
                                         'scan_history': memory_scan_history}),
                              (auth, {'save': memory_save, 'load': memory_load, 'delete': memory_delete}),
                              (analysis, {'record_scan': memory_record_scan}),
                              (app_module, {'save': memory_save, 'load': memory_load})):
            for name, replacement in names.items():
                active = patch.object(module, name, replacement)
                active.start(); self.addCleanup(active.stop)

    def files(self, mapping):
        for name, content in mapping.items():
            path = self.root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text(content, encoding='utf-8')
        return RepositoryModel(self.root)

    def info(self): return dict(id='a'*64, commit='b'*40, repo_url='https://github.com/example/demo', path=str(self.root), git_path=str(self.root))

class HistoryTests(FixtureCase):
    def test_persisted_history_limits_isolation_and_rules(self):
        from utils.analysis import analyze
        self.files({'main.py': 'import helper', 'helper.py': 'value=1'})
        rules = [dict(name='Boundary', source='main.py', target='helper.py')]
        with patch.dict(os.environ, {'MAX_SCAN_HISTORY':'2'}):
            analyze(self.info(), rules)
            analyze(self.info(), [])
            analyze(self.info(), rules)
        history = storage.scan_history(self.info()['repo_url'] + '/')
        self.assertEqual(len(history), 2)
        self.assertEqual(history[0]['violations'], 0)
        self.assertEqual(history[1]['violations'], 1)
        self.assertEqual(history[1]['rules'], rules)
        from utils.analysis import analyze
        analyze(self.info(), rules)
        self.assertEqual(storage.scan_history(self.info()['repo_url']), history)
        self.assertEqual(storage.scan_history('https://github.com/other/repo'), [])
        # Repeated reads preserve the public history response.
        self.assertEqual(storage.scan_history(self.info()['repo_url']), history)
        from app import app
        response = app.test_client().post('/scan-history', json={'repo_url': self.info()['repo_url']})
        self.assertEqual(response.json['scans'], history)

class ModelTests(FixtureCase):
    def test_repository_conventions_control_roots_exclusions_and_roles(self):
        from utils.analysis import analyze
        m = self.files({'navigator.config.json': json.dumps({'entry_points':['cli/start.ts'], 'exclude':['generated/*'], 'roles':{'cli/*':'Command line'}}),
            'cli/start.ts':'import "../lib";', 'lib.ts':'export const value=1;', 'generated/output.ts':'export const noise=1;'})
        self.assertEqual(m.entries, ['cli/start.ts'])
        self.assertNotIn('generated/output.ts', m.by_path)
        report = analyze(self.info())
        self.assertEqual(next(r['role'] for r in report['analysis'] if r['file']=='cli/start.ts'), 'Command line')
        for obsolete in ('flows', 'explanations', 'environment'):
            self.assertNotIn(obsolete, report)
        self.assertEqual(report['schema_version'], 2)

    def test_role_inference_ignores_host_directory_names(self):
        from utils.logic import detect_roles
        self.files({'plain.ts':'export const value=1;'})
        file=str(self.root/'plain.ts')
        self.assertEqual(detect_roles([file], self.root)[file], 'Unclassified')

    def test_invalid_repository_configuration_is_rejected(self):
        with self.assertRaises(ValueError):
            self.files({'navigator.config.json':'{"entry_points":["../outside"]}'})

    def test_runtime_limits_reject_invalid_values(self):
        from config import positive_int
        for invalid in ('0','-1','not-a-number'):
            with patch.dict(os.environ, {'TEST_LIMIT':invalid}), self.assertRaises(ValueError):
                positive_int('TEST_LIMIT', 1)

    def test_relative_alias_index_and_reexport(self):
        m = self.files({'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["src/*"]}}}',
            'src/main.ts': 'import { value } from "@/lib"; import "./style.css"; console.log(value);',
            'src/lib/index.ts': 'export { value } from "./value";', 'src/lib/value.ts': 'export const value = 1;', 'src/style.css': 'body {}'})
        self.assertEqual(set(m.edges), {('src/main.ts','src/lib/index.ts'), ('src/main.ts','src/style.css'), ('src/lib/index.ts','src/lib/value.ts')})
        self.assertFalse(m.unused_files())

    def test_python_relative_imports_and_external(self):
        m = self.files({'app.py':'from pkg import service\nimport requests', 'pkg/__init__.py':'', 'pkg/service.py':'from .helper import useful', 'pkg/helper.py':'def useful():\n return 1'})
        self.assertIn(('pkg/service.py','pkg/helper.py'), m.edges)
        self.assertIn(('app.py','pkg/service.py'), m.edges)
        self.assertEqual(next(r for r in m.relationships if r['specifier']=='requests')['status'], 'external')

    def test_same_basename_is_not_confused(self):
        m = self.files({'main.ts':'import "./one/util";', 'one/util.ts':'export const x=1;', 'two/util.ts':'export const y=1;'})
        self.assertEqual(m.edges, [('main.ts','one/util.ts')]); self.assertIn('two/util.ts', m.unused_files())

    def test_comments_and_strings_do_not_create_imports(self):
        m = self.files({'main.ts':'// import x from "./ghost"\nconst x = \'require("ghost")\';', 'app.py':'# import ghost\nx = "import ghost"'})
        self.assertEqual(m.edges, []); self.assertEqual(m.relationships, [])

    def test_unused_export_definition_is_not_usage(self):
        m = self.files({'main.ts':'import { used } from "./helper"; used();', 'helper.ts':'export function used() {}\nexport function unused() {}'})
        report = analyze_dead_code(m)
        self.assertEqual([s['name'] for s in report['dead_snippets']], ['unused'])
        self.assertEqual(report['dead_files'], [])

    def test_decorated_python_callbacks_are_conservative(self):
        m = self.files({'app.py':'from handlers import app', 'handlers.py':'app = object()\n@app.route("/")\ndef homepage():\n return "hi"'})
        self.assertNotIn('homepage', [s['name'] for s in analyze_dead_code(m)['dead_snippets']])

    def test_cycles_and_impact_paths(self):
        m = self.files({'main.ts':'import "./a";', 'a.ts':'import "./b";', 'b.ts':'import "./a";', 'tests/a.test.ts':'import "../a";'})
        self.assertEqual(m.cycles(), [['a.ts','b.ts']])
        impact = {i['file']: i for i in m.impact({'b.ts'})}
        self.assertEqual(impact['main.ts']['path'], ['main.ts','a.ts','b.ts']); self.assertTrue(impact['tests/a.test.ts']['is_test'])

    def test_rules_include_source_evidence(self):
        m = self.files({'src/components/Page.ts':'import "../../db";', 'db.ts':'export const db=1;'})
        findings = m.rule_violations([dict(name='Boundary', source='src/components/*', target='db.ts')])
        self.assertEqual(len(findings), 1); self.assertEqual(findings[0]['line'], 1)

    def test_no_roots_means_no_dead_file_claim(self):
        m = self.files({'library.ts':'export const publicAPI = 1;'})
        self.assertEqual(m.unused_files(), [])

    def test_external_scoped_packages_and_unresolved_relative(self):
        m = self.files({'main.ts':'import "@scope/package"; import "./missing"; import(name);'})
        self.assertEqual([r['status'] for r in m.relationships], ['external','unresolved']); self.assertTrue(m.warnings)

    def test_discovery_excludes_secrets_generated_and_binary(self):
        self.files({'.env':'SECRET=x', '.env.production':'SECRET=x', 'node_modules/vendor.js':'', 'dist/main.js':'', 'app.py':'', 'data.db':'binary'})
        self.assertEqual([Path(f).name for f in discover(self.root)], ['app.py'])

    def test_retrieval_finds_code_beyond_old_prefix(self):
        m = self.files({'app.py':'# filler\n'*500 + 'def reconcile_invoice():\n return "invoice reconciled"\n'})
        results = retrieve('reconcile invoice', m)
        self.assertTrue(results); self.assertEqual(results[0]['start_line'], 501)

    def test_compatibility_typescript_and_non_poetry(self):
        self.files({'package.json':'{}', 'tsconfig.json':'{}', 'pyproject.toml':'[project]\nname="demo"\nrequires-python=">=3.11"'})
        report = analyze_compatibility(str(self.root))
        self.assertIn('TypeScript', report['requirements']['Language']); self.assertNotIn('poetry', report['requirements']['Package Manager'])

    def test_citations_pin_commit_and_reject_invalid_ids(self):
        m = self.files({'app.py':'def invoice():\n return 1'})
        with patch('utils.chat.gemini.GEMINI_AVAILABLE', True), patch('utils.chat.gemini.generate', return_value='Invoice returns 1 [S1].'):
            answer = ask_code('invoice', m, self.info())
        self.assertEqual(answer['status'], 'answered'); self.assertIn('b'*40, answer['citations'][0]['url'])
        with patch('utils.chat.gemini.GEMINI_AVAILABLE', True), patch('utils.chat.gemini.generate', return_value='Invented [S99]'):
            self.assertEqual(ask_code('invoice', m, self.info())['status'], 'invalid_citations')

class SecurityTests(FixtureCase):
    def test_background_job_completes_and_failure_is_visible(self):
        from app import app
        self.files({'app.py':'print(1)'})
        client = app.test_client()
        with patch('app.acquire', return_value=self.info()):
            response=client.post('/jobs',json={'repo_url':self.info()['repo_url']})
            self.assertEqual(response.status_code,202)
            for _ in range(100):
                job=client.get('/jobs/'+response.json['job_id']).json
                if job['status'] in {'complete','failed'}: break
                time.sleep(.02)
        self.assertEqual(job['status'],'complete'); self.assertEqual(job['result']['commit'],self.info()['commit'])
        with patch('app.acquire',side_effect=ValueError('Repository too large')):
            response=client.post('/jobs',json={'repo_url':self.info()['repo_url']})
            for _ in range(100):
                job=client.get('/jobs/'+response.json['job_id']).json
                if job['status']=='failed': break
                time.sleep(.02)
        self.assertEqual(job['error'],'Repository too large')

    def test_url_allowlist(self):
        for url in ['file:///etc/passwd', 'https://github.com.evil/a/b', 'http://127.0.0.1/a/b', 'https://user@github.com/a/b', 'https://github.com/a/b?x=1', 'https://github.com/../b']:
            with self.subTest(url=url), self.assertRaises(ValueError): storage.canonical_url(url)
        self.assertEqual(storage.canonical_url('https://github.com/a/b.git'), 'https://github.com/a/b')

    def test_api_path_containment_and_snapshot_mismatch(self):
        from app import app
        self.files({'app.py':'print(1)'})
        storage.save('snapshot', 'a'*64, self.info())
        client = app.test_client()
        for path in ['../secret.txt', str(self.root.parent/'secret.txt'), '.env']:
            self.assertEqual(client.post('/file-content', json={'snapshot_id':'a'*64,'file_path':path}).status_code, 403)
        response = client.post('/file-content', json={'snapshot_id':'a'*64,'file_path':'app.py'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(client.post('/dead-code', json={'snapshot_id':'a'*64,'repo_url':'https://github.com/other/repo'}).status_code, 400)

    def test_sessions_are_isolated_and_logout_clears_server_data(self):
        from app import app
        a, b = app.test_client(), app.test_client()
        storage.save('session','alice', dict(logged_in=True,provider='github',profile={'name':'Alice'},repos=[],expires=time.time()+100))
        with a.session_transaction() as s: s['sid']='alice'
        self.assertTrue(a.get('/auth/me').json['logged_in']); self.assertFalse(b.get('/auth/me').json['logged_in'])
        self.assertNotIn('access_token', a.get('/auth/me').json)
        self.assertEqual(a.post('/auth/logout', json={}).status_code,200); self.assertIsNone(storage.load('session','alice'))

    def test_oauth_state_and_csrf(self):
        from app import app
        client = app.test_client()
        self.assertEqual(client.get('/auth/github/callback?code=x&state=bad').status_code, 400)
        self.assertEqual(client.post('/auth/logout').status_code,415)
        self.assertEqual(client.post('/auth/logout', json={}, headers={'Origin':'https://evil.example'}).status_code,403)

class GitTests(FixtureCase):
    def test_ownership_window_concentration_churn_and_coverage(self):
        from datetime import datetime, timedelta, timezone
        from utils.ownership import analyze_ownership, bus_factor
        self.assertEqual(bus_factor({'A': 2, 'B': 2}), 1)
        self.assertEqual(bus_factor({'A': 1, 'B': 1, 'C': 1}), 2)
        self.assertEqual(bus_factor({}), 0)
        def run(*args, author=None, day=None):
            env = dict(os.environ)
            if author:
                env.update(GIT_AUTHOR_NAME=author, GIT_COMMITTER_NAME=author,
                           GIT_AUTHOR_EMAIL='test@example.invalid', GIT_COMMITTER_EMAIL='test@example.invalid',
                           GIT_AUTHOR_DATE=day.isoformat(), GIT_COMMITTER_DATE=day.isoformat())
            return subprocess.check_output(['git', '-C', str(self.root), *args], text=True, env=env).strip()
        now = datetime(2026, 11, 6, tzinfo=timezone.utc)
        run('init')
        self.files({'core/a.py':'value=1\n', 'ui/b.py':'import core.a\n'})
        run('add', '.'); run('commit', '-m', 'old', author='Old Contributor', day=now-timedelta(days=110))
        (self.root/'core/a.py').write_text('value=2\nmore=1\n', encoding='utf-8')
        run('add', '.'); run('commit', '-m', 'core update', author='Alice', day=now-timedelta(days=20))
        (self.root/'core/a.py').write_text('value=3\nmore=2\n', encoding='utf-8')
        run('add', '.'); run('commit', '-m', 'core update 2', author='Alice', day=now-timedelta(days=10))
        (self.root/'ui/b.py').write_text('import core.a\nprint(1)\n', encoding='utf-8')
        (self.root/'core/a.py').write_text('value=4\nmore=3\n', encoding='utf-8')
        run('add', '.'); run('commit', '-m', 'ui update', author='Bob', day=now-timedelta(days=5))
        info=dict(self.info(), git_path=str(self.root), commit=run('rev-parse', 'HEAD'))
        report=analyze_ownership(info, now=now)
        self.assertTrue(report['coverage']['complete'])
        self.assertEqual(report['summary']['active_contributors'], 2)
        self.assertEqual(report['summary']['estimated_bus_factor'], 1)
        core=next(m for m in report['modules'] if m['module']=='core')
        self.assertEqual(core['concentration'], 0.667)
        self.assertGreater(core['churn_lines'], 0)
        self.assertEqual(core['contributors'][0]['name'], 'Alice')
        self.assertEqual(core['contributors'][1]['name'], 'Bob')
        self.assertNotIn('test@example.invalid', str(report))
        self.assertEqual(report['summary']['high_risk_hotspots'], 0)
        self.assertNotIn('Old Contributor', str(report))
        with patch('utils.ownership.MAX_COMMITS', 2):
            partial=analyze_ownership(info, now=now)
        self.assertFalse(partial['coverage']['complete'])
        self.assertTrue(partial['coverage']['commit_limit_reached'])
        self.assertIsNone(partial['coverage']['oldest_available_commit'])
        snapshot=storage.snapshot(info['repo_url'], self.root, info['commit'])
        from app import app
        response=app.test_client().post('/ownership', json={'repo_url':info['repo_url'], 'snapshot_id':snapshot['id']})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json['commit'], info['commit'])
        self.assertEqual(app.test_client().post('/ownership', json={'repo_url':'https://github.com/other/repo', 'snapshot_id':snapshot['id']}).status_code, 400)
        shallow=self.root / 'shallow.git'
        subprocess.check_call(['git', 'clone', '--bare', '--depth', '1', self.root.as_uri(), str(shallow)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        shallow_info=dict(info, git_path=str(shallow))
        shallow_report=analyze_ownership(shallow_info, now=now)
        self.assertFalse(shallow_report['coverage']['complete'])
        self.assertFalse(shallow_report['coverage']['commit_limit_reached'])

    def test_deleted_dependency_impacts_base_graph(self):
        from utils.git_diff import get_git_changes
        def run(*args): return subprocess.check_output(['git','-C',str(self.root),*args], text=True).strip()
        run('init'); run('config','user.email','test@example.invalid'); run('config','user.name','Test')
        self.files({'main.ts':'import { value } from "./helper"; console.log(value);','helper.ts':'export const value=1;', 'helper.test.ts':'import { value } from "./helper"; console.log(value);'})
        run('add','.'); run('commit','-m','base'); base=run('rev-parse','HEAD')
        (self.root/'helper.ts').unlink(); run('add','-u'); run('commit','-m','delete helper'); target=run('rev-parse','HEAD')
        info=dict(self.info(), git_path=str(self.root), commit=target)
        changes=get_git_changes(info,base,target)
        self.assertIn('helper.ts',changes['changed_files'])
        self.assertEqual([p['commit'] for p in changes['architecture_timeline']], [base, target])
        self.assertGreater(changes['architecture_timeline'][0]['dependencies'], changes['architecture_timeline'][1]['dependencies'])
        test = next(t for t in changes['recommended_tests'] if t['file'] == 'helper.test.ts')
        self.assertEqual(test['evidence'][0]['evidence_snapshot'], 'base')
        impact=next(i for i in changes['impacts'] if i['file']=='main.ts')
        self.assertEqual(impact['evidence'][0]['evidence_snapshot'],'base')
        cached=storage.snapshot(info['repo_url'],self.root,target)
        self.assertEqual(cached['commit'],target)

if __name__ == '__main__': unittest.main()
