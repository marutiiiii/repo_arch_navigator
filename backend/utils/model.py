"""One evidence-preserving file graph shared by every analysis feature."""
import ast
import json
import os
import subprocess
from collections import defaultdict, deque
from pathlib import Path
from fnmatch import fnmatchcase
from config import MAX_FILES, MAX_FILE_BYTES, PARSER_TIMEOUT
from utils.repository_config import read_config, validate_rules

SOURCE_EXTENSIONS = {'.py', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts'}
TEXT_EXTENSIONS = SOURCE_EXTENSIONS | {'.json', '.md', '.txt', '.toml', '.yaml', '.yml', '.html', '.css', '.scss', '.sql', '.ini', '.cfg', '.rst'}
EXCLUDED = {'.git', 'node_modules', '.venv', 'venv', 'dist', 'build', '__pycache__', '.next', 'coverage', '.cache', '.navigator', '.tmp'}

def discover(root, warnings=None):
    root = Path(root).resolve()
    conventions = read_config(root)
    files = []
    for directory, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = sorted(d for d in dirs if d not in EXCLUDED and not Path(directory, d).is_symlink())
        for name in sorted(names):
            p = Path(directory, name)
            if p.is_symlink() or name.startswith('.env') or p.suffix.lower() in {'.pem', '.key'}:
                continue
            if any(fnmatchcase(p.relative_to(root).as_posix(), pattern) for pattern in conventions.get("exclude", [])): continue
            eligible = p.suffix.lower() in TEXT_EXTENSIONS or name in {'Dockerfile', 'Pipfile', '.nvmrc', '.python-version'}
            if eligible and p.stat().st_size > MAX_FILE_BYTES:
                if warnings is not None: warnings.append(dict(file=p.relative_to(root).as_posix(), line=1, message='File exceeds the indexing size limit and was omitted.'))
                continue
            if eligible:
                files.append(str(p.resolve()))
                if len(files) > MAX_FILES:
                    raise ValueError(f'Repository exceeds the {MAX_FILES} eligible-file limit.')
    return files

def python_data(file):
    tree = ast.parse(Path(file).read_text(encoding='utf-8-sig'), filename=file)
    imports, definitions, refs, warnings = [], [], set(), []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.append(dict(specifier=alias.name, names=['*'], line=node.lineno, level=0, kind='import'))
        elif isinstance(node, ast.ImportFrom):
            imports.append(dict(specifier=node.module or '', names=[a.name for a in node.names], line=node.lineno, level=node.level, kind='import'))
        elif isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
            refs.add(node.id)
        elif isinstance(node, ast.Attribute):
            refs.add(node.attr)
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in {'__import__', 'eval', 'exec'}:
            warnings.append(dict(line=node.lineno, message='Dynamic execution limits static analysis.'))
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            definitions.append(dict(name=node.name, lineno=node.lineno, end_lineno=node.end_lineno,
                kind='class' if isinstance(node, ast.ClassDef) else 'function', exported=True,
                decorated=bool(node.decorator_list)))
    return dict(imports=imports, definitions=definitions, references=sorted(refs), warnings=warnings)

class RepositoryModel:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.conventions = read_config(self.root)
        self.warnings = []
        self.files = discover(self.root, self.warnings)
        self.by_path = {self.short(f): f for f in self.files}
        self.data, self.relationships = {}, []
        js_files = [f for f in self.files if Path(f).suffix in SOURCE_EXTENSIONS - {'.py'}]
        if js_files:
            try:
                proc = subprocess.run(['node', str(Path(__file__).with_name('js_analyzer.cjs'))],
                    input=json.dumps(dict(root=str(self.root), files=self.files)), text=True,
                    encoding='utf-8', capture_output=True, timeout=PARSER_TIMEOUT, check=True)
                self.data.update(json.loads(proc.stdout))
            except (OSError, subprocess.SubprocessError, ValueError) as exc:
                raise ValueError('JS/TS analysis requires Node.js and TypeScript. Run npm ci in the project root or backend directory.') from exc
        for file in self.files:
            if Path(file).suffix == '.py':
                try:
                    self.data[file] = python_data(file)
                except (SyntaxError, UnicodeError) as exc:
                    self.warnings.append(dict(file=self.short(file), line=getattr(exc, 'lineno', 1), message='Python parsing failed; this file was not analyzed.'))
        for file, data in self.data.items():
            for w in data['warnings']:
                self.warnings.append(dict(file=self.short(file), **w))
            for imp in data['imports']:
                if Path(file).suffix == '.py':
                    self._python_relationships(file, imp)
                else:
                    self._relationship(file, imp, imp.get('target'), imp['status'])
        self.edges = sorted({(r['source'], r['target']) for r in self.relationships if r['status'] == 'resolved'})
        self.adj, self.reverse = defaultdict(set), defaultdict(set)
        for src, dst in self.edges:
            self.adj[src].add(dst)
            self.reverse[dst].add(src)
        self.entries = self._entries()
        if not self.entries: self.warnings.append(dict(file='', line=1, message='No entry points recognized. Unused-file classification is disabled.'))
        self.reachable = self._reachable(self.entries)

    def short(self, file):
        return Path(file).resolve().relative_to(self.root).as_posix()

    def _relationship(self, file, imp, target, status):
        self.relationships.append(dict(source=self.short(file), target=self.short(target) if target else None,
            specifier=('.' * imp.get('level', 0)) + imp['specifier'], line=imp['line'], kind=imp['kind'],
            names=imp['names'], status=status, reason='Resolved to a repository file' if target else 'External package or unresolved static module'))

    def _python_relationships(self, file, imp):
        bases = [self.root, self.root / 'src', Path(file).parent]
        if imp['level']:
            base = Path(file).parent
            for _ in range(imp['level'] - 1):
                base = base.parent
            bases = [base]
        module = imp['specifier'].replace('.', '/')
        def resolve(part):
            for base in bases:
                for p in [base / (part + '.py'), base / part / '__init__.py']:
                    if str(p.resolve()) in self.files:
                        return str(p.resolve())
            return None
        target = resolve(module) if module else None
        children = [resolve('/'.join(p for p in [module, name] if p)) for name in imp['names'] if name != '*']
        targets = list(dict.fromkeys([p for p in [target, *children] if p]))
        if targets:
            for p in targets:
                self._relationship(file, imp, p, 'resolved')
        else:
            self._relationship(file, imp, None, 'unresolved' if imp['level'] else 'external')

    def _entries(self):
        if "entry_points" in self.conventions:
            return sorted(p for p in self.by_path if any(fnmatchcase(p, pattern) for pattern in self.conventions["entry_points"]))
        entries = set()
        conventional = {'main.py', 'app.py', 'manage.py', '__main__.py', 'wsgi.py', 'asgi.py', 'main.ts', 'main.tsx', 'main.js', 'main.jsx', 'index.js', 'index.ts', 'index.tsx', 'server.js', 'server.ts'}
        for rel, file in self.by_path.items():
            p = Path(rel)
            if p.name in conventional or self.is_test(rel) or any(x in p.parts for x in ('pages', 'routes', 'migrations')) or p.name.startswith(('vite.config.', 'vitest.config.', 'next.config.')):
                entries.add(rel)
            if p.suffix == '.py':
                text = Path(file).read_text(encoding='utf-8', errors='replace')
                try:
                    tree = ast.parse(text)
                    for stmt in tree.body:
                        if isinstance(stmt, ast.If) and isinstance(stmt.test, ast.Compare) and any(isinstance(n, ast.Name) and n.id == '__name__' for n in ast.walk(stmt.test)) and any(isinstance(n, ast.Constant) and n.value == '__main__' for n in ast.walk(stmt.test)):
                            entries.add(rel)
                except SyntaxError: pass
            if p.name == 'package.json':
                try:
                    package = json.loads(Path(file).read_text(encoding='utf-8'))
                    def paths(value):
                        if isinstance(value, str): yield value
                        elif isinstance(value, dict):
                            for v in value.values(): yield from paths(v)
                        elif isinstance(value, list):
                            for v in value: yield from paths(v)
                    for key in ('main', 'module', 'browser', 'bin', 'exports'):
                        for item in paths(package.get(key)):
                            candidate = (Path(file).parent / item).resolve()
                            if str(candidate) in self.files: entries.add(self.short(candidate))
                except (ValueError, OSError): pass
        return sorted(entries)

    @staticmethod
    def is_test(path):
        return any(x in Path(path).parts for x in ('test', 'tests', '__tests__')) or Path(path).name.startswith('test_') or any(x in path for x in ('.test.', '.spec.'))

    def _reachable(self, roots):
        seen, queue = set(roots), deque(roots)
        while queue:
            for node in self.adj[queue.popleft()]:
                if node not in seen:
                    seen.add(node); queue.append(node)
        return seen

    def unused_files(self):
        if not self.entries: return []
        return sorted(p for p in self.by_path if Path(p).suffix in SOURCE_EXTENSIONS and p not in self.reachable and not p.endswith('.d.ts') and Path(p).name != '__init__.py')

    def impact(self, changed):
        paths = {p: [p] for p in changed}
        queue = deque(sorted(changed))
        while queue:
            curr = queue.popleft()
            for parent in sorted(self.reverse[curr]):
                if parent not in paths:
                    paths[parent] = [parent, *paths[curr]]; queue.append(parent)
        return [dict(file=f, path=p, depth=len(p)-1, is_test=self.is_test(f)) for f, p in sorted(paths.items()) if f not in changed]

    def cycles(self):
        # Iterative Kosaraju: bounded stack even for large repositories.
        visited, order = set(), []
        for node in self.by_path:
            stack = [(node, False)]
            while stack:
                n, done = stack.pop()
                if done: order.append(n); continue
                if n in visited: continue
                visited.add(n); stack.append((n, True))
                stack.extend((v, False) for v in sorted(self.adj[n]) if v not in visited)
        visited, groups = set(), []
        for node in reversed(order):
            if node in visited: continue
            group, stack = [], [node]
            while stack:
                n = stack.pop()
                if n in visited: continue
                visited.add(n); group.append(n); stack.extend(self.reverse[n] - visited)
            if len(group) > 1 or node in self.adj[node]: groups.append(sorted(group))
        return sorted(groups)

    def rule_violations(self, rules):
        from fnmatch import fnmatchcase
        findings = []
        for rule in validate_rules(rules):
            for rel in self.relationships:
                if rel['target'] and fnmatchcase(rel['source'], rule['source']) and fnmatchcase(rel['target'], rule['target']):
                    findings.append(dict(rule=rule['name'], **rel))
        return findings
