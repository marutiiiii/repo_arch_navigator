"""Optional, bounded declarative conventions; repository code is never executed."""
import json
from pathlib import Path

def validate_rules(rules):
    if not isinstance(rules, list) or len(rules) > 30:
        raise ValueError('Provide at most 30 architecture rules.')
    for rule in rules:
        if not isinstance(rule, dict) or not all(isinstance(rule.get(k), str) and 0 < len(rule[k]) <= 200 for k in ('name', 'source', 'target')):
            raise ValueError('Each architecture rule needs name, source and target glob strings.')
    return rules

def read_config(root):
    path = Path(root) / 'navigator.config.json'
    if not path.exists() or path.is_symlink(): return {}
    if path.stat().st_size > 32000: raise ValueError('navigator.config.json exceeds 32 KB.')
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict): raise ValueError('navigator.config.json must contain an object.')
    if set(data) - {'entry_points', 'exclude', 'roles'}: raise ValueError('Unknown navigator.config.json option.')
    for key in ('entry_points', 'exclude'):
        values = data.get(key, [])
        if not isinstance(values, list) or len(values) > 100 or any(not isinstance(v, str) or not v or len(v) > 200 or '..' in v.split('/') or v.startswith('/') for v in values):
            raise ValueError(f'{key} must contain at most 100 repository-relative glob patterns.')
    roles = data.get('roles', {})
    if not isinstance(roles, dict) or len(roles) > 50 or any(not isinstance(k, str) or len(k) > 200 or not isinstance(v, str) or not v.strip() or len(v) > 60 for k,v in roles.items()):
        raise ValueError('roles must map up to 50 path globs to short role names.')
    return data
