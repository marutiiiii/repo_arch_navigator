from config import GIT_DEPTH
from utils.storage import git, resolve_commit, snapshot, model_for

def get_git_changes(info, base=None, target=None, rules=None):
    repo = info['git_path']; target_sha = resolve_commit(repo, target or info['commit'])
    parent = git(repo, 'rev-list', '--parents', '-n', '1', target_sha).split()
    if base: base_sha = resolve_commit(repo, base)
    elif len(parent) > 1: base_sha = parent[1]
    else: base_sha = None
    target_info = snapshot(info['repo_url'], repo, target_sha)
    target_model = model_for(target_info['path'])
    if base_sha:
        base_info = snapshot(info['repo_url'], repo, base_sha); base_model = model_for(base_info['path'])
        diff = git(repo, 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', base_sha, target_sha, '--')
        names = git(repo, 'diff', '--name-only', '-z', '--no-renames', base_sha, target_sha, '--').split('\0')
        stats = git(repo, 'diff', '--numstat', '--no-renames', base_sha, target_sha, '--')
    else:
        base_model = None; diff = ''; names = []; stats = ''
    changed = sorted(n for n in names if n)
    impacts = {}
    for label, model in [('base', base_model), ('target', target_model)]:
        if model:
            for impact in model.impact(set(changed)):
                impact['evidence_snapshot'] = label
                impacts.setdefault(impact['file'], []).append(impact)
    added = removed = 0
    for row in stats.splitlines():
        parts = row.split('\t')
        if len(parts) >= 3:
            added += int(parts[0]) if parts[0].isdigit() else 0
            removed += int(parts[1]) if parts[1].isdigit() else 0
    commit = git(repo, 'show', '-s', '--format=%s%x00%an%x00%aI', target_sha).split('\0')
    base_cycles = {tuple(c) for c in base_model.cycles()} if base_model else set()
    def metrics(model, sha):
        return dict(commit=sha, files=len(model.by_path), dependencies=len(model.edges), cycles=len(model.cycles()), violations=len(model.rule_violations(rules or [])))
    timeline = ([metrics(base_model, base_sha)] if base_model else []) + [metrics(target_model, target_sha)]
    recommended = [dict(file=f, reason='Imports a changed file through the displayed dependency path.', evidence=e) for f, e in sorted(impacts.items()) if target_model.is_test(f) and f in target_model.by_path]
    recommended += [dict(file=f, reason='This test itself changed.', evidence=[]) for f in changed if target_model.is_test(f) and f in target_model.by_path and f not in impacts]
    return dict(commit=dict(message=commit[0], author=commit[1], timestamp=commit[2], sha=target_sha), base_commit=base_sha, target_commit=target_sha,
        architecture_timeline=timeline, recommended_tests=recommended,
        stats=dict(added=added, removed=removed, modified=len(changed)), diff_raw=diff, changed_files=changed,
        impacts=[dict(file=f, evidence=evidence, is_test=target_model.is_test(f)) for f, evidence in sorted(impacts.items())],
        new_cycles=[c for c in target_model.cycles() if tuple(c) not in base_cycles],
        limitations=['Potential impact follows resolved imports, not proven runtime failures.', 'Both base and target graphs are inspected, including deleted relationships.', f'Comparison is limited to the fetched history (depth {GIT_DEPTH}).'] + (['No parent commit is available; select an explicit base if the history is shallow.'] if not base_sha else []))
