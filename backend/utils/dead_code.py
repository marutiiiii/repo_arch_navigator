"""Conservative candidates, never a guarantee that code can be deleted."""
from pathlib import Path

def analyze_dead_code(model):
    files = model.unused_files(); snippets, intervals = [], {}
    for path in files:
        intervals[path] = set(range(1, len(Path(model.by_path[path]).read_text(encoding='utf-8', errors='replace').splitlines()) + 1))
    for file, data in model.data.items():
        rel = model.short(file)
        if rel in files or model.is_test(rel): continue
        imported = set()
        for edge in model.relationships:
            if edge['target'] == rel: imported.update(edge['names'])
        for definition in data['definitions']:
            name = definition['name']
            if definition.get('decorated') or name.startswith('__') or name in data['references'] or name in imported or '*' in imported or (definition.get('default') and 'default' in imported): continue
            if rel in model.entries and definition.get('exported'): continue
            snippet = dict(file=rel, name=name, kind=definition['kind'], lineno=definition['lineno'], end_lineno=definition['end_lineno'],
                lines=definition['end_lineno']-definition['lineno']+1, is_private=name.startswith('_'), confidence='review',
                reason='No static reference to this top-level declaration was found. Dynamic or external use remains possible.')
            snippets.append(snippet); intervals.setdefault(rel, set()).update(range(snippet['lineno'], snippet['end_lineno'] + 1))
    return dict(summary=dict(dead_files=len(files), dead_snippets=len(snippets), total_lines_recoverable=sum(len(v) for v in intervals.values())),
        dead_files=[dict(file=f, lines=len(intervals[f]), confidence='review', reason='Not reachable from recognized entry points through resolved imports.') for f in files],
        dead_snippets=snippets, limitations=['Candidates require manual review; dynamic imports, framework discovery and external consumers can hide usage.', 'Symbol matching is conservative and top-level only; it is not a whole-program call graph.'])
