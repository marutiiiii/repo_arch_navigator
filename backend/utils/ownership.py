"""Bounded, commit-pinned contributor activity. No email addresses are read."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import PurePosixPath
from math import log1p

from config import positive_int
from utils.storage import git, model_for

WINDOW_DAYS = 90
MAX_COMMITS = min(positive_int('MAX_OWNERSHIP_COMMITS', 250), 1000)
MAX_RECORDS = min(positive_int('MAX_OWNERSHIP_FILE_EVENTS', 6000), 20000)
MAX_LOG_BYTES = min(positive_int('MAX_OWNERSHIP_LOG_BYTES', 4000000), 16000000)


def module_for(path):
    parts = PurePosixPath(path).parts
    return parts[0] if len(parts) > 1 else '(root)'


def bus_factor(activity):
    total = sum(activity.values())
    if not total:
        return 0
    covered = 0
    for index, count in enumerate(sorted(activity.values(), reverse=True), 1):
        covered += count
        if covered * 2 >= total:
            return index
    return 0


def analyze_ownership(info, now=None):
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=WINDOW_DAYS)
    model = model_for(info['path'])
    # Include one older commit when available to establish whether the full
    # requested window was reached. Limit both commits and parsed file events.
    raw = git(info['git_path'], 'log', f'--max-count={MAX_COMMITS + 1}',
              '--no-renames', '--format=%x1e%H%x00%cI%x00%aN%x00',
              '--numstat', '-z', info['commit'], binary=True)
    if len(raw) > MAX_LOG_BYTES:
        raise ValueError('Ownership history exceeds the configured log-size limit.')
    chunks = raw.split(b'\x1e')[1:]
    oldest = None
    events = 0
    truncated = len(chunks) > MAX_COMMITS
    module_activity = defaultdict(Counter)
    module_churn = Counter()
    module_commits = defaultdict(set)
    contributor_files = defaultdict(lambda: defaultdict(Counter))
    recent = defaultdict(list)
    for chunk in chunks[:MAX_COMMITS]:
        header = chunk.split(b'\x00', 3)
        if len(header) != 4:
            continue
        sha = header[0].decode('ascii', errors='replace')
        try:
            date = datetime.fromisoformat(header[1].decode('ascii')).astimezone(timezone.utc)
        except ValueError:
            continue
        oldest = date if oldest is None or date < oldest else oldest
        if not cutoff <= date <= now:
            continue
        name = header[2].decode('utf-8', errors='replace').strip() or '(unknown)'
        fields = header[3].lstrip(b'\x00\n').split(b'\x00')
        for field in fields:
            if not field:
                continue
            parts = field.lstrip(b'\n').split(b'\t', 2)
            if len(parts) != 3:
                continue
            path = parts[2].decode('utf-8', errors='replace')
            if path not in model.by_path:
                continue
            events += 1
            if events > MAX_RECORDS:
                raise ValueError('Ownership history exceeds the configured file-event limit.')
            module = module_for(path)
            churn = sum(int(n) for n in parts[:2] if n.isdigit())
            module_activity[module][name] += 1
            module_churn[module] += churn
            module_commits[module].add(sha)
            contributor_files[name][module][path] += 1
            if len(recent[name]) < 20:
                recent[name].append(dict(file=path, module=module, commit=sha, date=date.isoformat(), lines_changed=churn))

    importance = Counter()
    for module in module_activity:
        for path in model.by_path:
            if module_for(path) == module:
                importance[module] += len(model.reverse[path]) + (2 if path in model.entries else 0)
    max_activity = max((sum(c.values()) for c in module_activity.values()), default=0)
    max_churn = max(module_churn.values(), default=0)
    max_importance = max(importance.values(), default=0)
    modules = []
    for module, counts in module_activity.items():
        total = sum(counts.values())
        concentration = max(counts.values()) / total
        factors = dict(activity=round(log1p(total) / log1p(max_activity), 3),
                       churn=round(log1p(module_churn[module]) / log1p(max_churn), 3) if max_churn else 0,
                       importance=round(log1p(importance[module]) / log1p(max_importance), 3) if max_importance else 0,
                       concentration=round(concentration, 3))
        score = round(100 * (0.30 * factors['activity'] + 0.25 * factors['churn'] +
                             0.25 * factors['importance'] + 0.20 * factors['concentration']), 1)
        modules.append(dict(module=module, contributors=[dict(name=n, activity=count, share=round(count / total, 3))
                                                   for n, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))],
                            contributor_count=len(counts), file_touches=total, commits=len(module_commits[module]),
                            churn_lines=module_churn[module], concentration=round(concentration, 3),
                            bus_factor=bus_factor(counts), architectural_importance=importance[module],
                            hotspot_score=score, hotspot_factors=factors))
    modules.sort(key=lambda row: row['module'])
    people = Counter()
    for counts in module_activity.values():
        people.update(counts)
    contributors = [dict(name=name, file_touches=touches,
                         modules=[dict(module=module, file_touches=sum(files.values()), files=[dict(file=file, touches=count) for file, count in files.most_common(15)])
                                  for module, files in sorted(contributor_files[name].items(), key=lambda item: -sum(item[1].values()))],
                         recent_changes=recent[name]) for name, touches in sorted(people.items(), key=lambda item: (-item[1], item[0]))]
    complete = oldest is not None and oldest <= cutoff
    coverage = dict(requested_since=cutoff.isoformat(), requested_until=now.isoformat(),
                    oldest_available_commit=oldest.isoformat() if oldest and not truncated else None,
                    oldest_inspected_commit=oldest.isoformat() if oldest else None,
                    actual_since=max(cutoff, oldest).isoformat() if oldest else None,
                    complete=complete, commit_limit_reached=truncated,
                    commits_inspected=min(len(chunks), MAX_COMMITS), file_events=events)
    return dict(commit=info['commit'], coverage=coverage,
                summary=dict(active_contributors=len(people), concentrated_modules=sum(m['concentration'] >= 0.75 for m in modules),
                             high_risk_hotspots=sum(m['hotspot_score'] >= 70 and m['commits'] >= 3 and
                                                    m['churn_lines'] >= 20 and m['architectural_importance'] > 0 for m in modules),
                             estimated_bus_factor=bus_factor(people)),
                modules=modules, hotspots=sorted(modules, key=lambda row: (-row['hotspot_score'], row['module']))[:10],
                contributors=contributors,
                methodology=dict(activity='One file touch per contributor per commit; shares use touches, not line counts.',
                                 concentration='Largest contributor activity share in a module; 75% or more is concentrated.',
                                 bus_factor='Fewest contributors accounting for at least 50% of measured file touches.',
                                 hotspot='0.30 activity + 0.25 changed lines + 0.25 incoming imports/entry points + 0.20 concentration; each factor normalized within this report. High-risk count also requires at least 3 commits, 20 changed lines, and architectural importance.',
                                 limitations=['Names may collide or change; emails are intentionally excluded.',
                                              'Committer dates select the 90-day window; author names label contributors.',
                                              'Shallow Git history and processing limits can shorten coverage.',
                                              'This measures recorded Git activity, not expertise or staffing risk.']))
