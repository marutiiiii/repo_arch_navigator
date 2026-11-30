from utils.logic import build_file_tree, detect_roles
from utils.storage import model_for, record_scan
from config import IMPORT_MEDIUM_THRESHOLD, IMPORT_HIGH_THRESHOLD

LIMITATIONS = ['Supported dependency languages: Python and JavaScript/TypeScript.', 'Imports are not execution or call-flow traces.', 'Dynamic loading, custom framework discovery, inherited TS configurations and external consumers may be unresolved.', 'Entry points are inferred; unused findings require review.']
DEFAULT_RULES = []

def analyze(info, rules=None):
    model = model_for(info['path']); unused = set(model.unused_files()); roles = detect_roles(model.files, info["path"], model.conventions.get("roles"))
    rows = []
    for rel, file in model.by_path.items():
        score = len(model.reverse[rel])
        rows.append(dict(file=rel, score=score, tag='HIGH' if score >= IMPORT_HIGH_THRESHOLD else 'MEDIUM' if score >= IMPORT_MEDIUM_THRESHOLD else 'LOW', role=roles[file], is_entry=rel in model.entries, is_dead=rel in unused))
    nodes = [dict(id=r['file'], label=r['file'], type='entry' if r['is_entry'] else 'file', **{k: r[k] for k in ('score', 'tag', 'is_entry', 'is_dead')}) for r in rows]
    edges = [dict(id=f'e{i}', source=s, target=t) for i, (s,t) in enumerate(model.edges)]
    findings = model.rule_violations(DEFAULT_RULES if rules is None else rules)
    result = dict(repo_url=info['repo_url'], snapshot_id=info['id'], commit=info['commit'], entry_point=model.entries[0] if model.entries else None, entry_points=model.entries,
        total_files=len(rows), total_dependencies=len(edges), analysis=rows, file_tree=build_file_tree(model.files, info['path']), graph=dict(nodes=nodes, edges=edges),
        relationships=model.relationships, unresolved_imports=[r for r in model.relationships if r['status']=='unresolved'], warnings=model.warnings,
        circular_dependencies=model.cycles(), architecture_violations=findings, limitations=LIMITATIONS,
        conventions=model.conventions, schema_version=2,
        score_definition=dict(metric='unique incoming file imports', medium_threshold=IMPORT_MEDIUM_THRESHOLD, high_threshold=IMPORT_HIGH_THRESHOLD))

    record_scan(result, DEFAULT_RULES if rules is None else rules)
    return result
