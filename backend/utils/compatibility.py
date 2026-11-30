"""Manifest requirements, not a claim that an arbitrary machine is compatible."""
import json
import tomllib
from pathlib import Path
from utils.model import discover

def analyze_compatibility(repo_path):
    files = discover(repo_path); languages, managers, services = set(), set(), set()
    issues, suggestions, commands, manifests = [], [], [], []
    for file in files:
        p = Path(file); rel = p.relative_to(repo_path).as_posix()
        if p.name not in {'package.json', 'pyproject.toml', 'requirements.txt', 'Pipfile', 'Dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', '.nvmrc', '.python-version'}: continue
        manifests.append(rel)
        try:
            if p.name == 'package.json':
                data = json.loads(p.read_text(encoding='utf-8'))
                languages.add('TypeScript' if (p.parent / 'tsconfig.json').exists() else 'JavaScript'); services.add('Node.js')
                locks = [(name, manager) for name, manager in [('package-lock.json', 'npm'), ('yarn.lock', 'yarn'), ('pnpm-lock.yaml', 'pnpm'), ('bun.lock', 'bun'), ('bun.lockb', 'bun')] if (p.parent / name).exists()]
                selected = data.get('packageManager', '').split('@')[0] or (locks[0][1] if locks else 'npm')
                if selected not in {'npm', 'pnpm', 'yarn', 'bun'}: selected = 'npm'
                managers.add(selected)
                if len({m for _, m in locks}) > 1: issues.append(f'{rel}: multiple package-manager lock files.')
                commands.append(f'# In {p.parent.relative_to(repo_path).as_posix()}\n{selected} install')
                if data.get('engines'): suggestions.append(f'{rel}: required engines {json.dumps(data["engines"], sort_keys=True)}')
                deps = {**data.get('dependencies', {}), **data.get('devDependencies', {})}
                for package, service in [('pg', 'PostgreSQL'), ('mongodb', 'MongoDB'), ('mongoose', 'MongoDB'), ('redis', 'Redis')]:
                    if package in deps: services.add(service + ' (inferred from dependency)')
            elif p.name == 'pyproject.toml':
                data = tomllib.loads(p.read_text(encoding='utf-8')); languages.add('Python')
                manager = 'poetry' if 'poetry' in data.get('tool', {}) else 'pip'; managers.add(manager)
                commands.append(f'# In {p.parent.relative_to(repo_path).as_posix()}\n' + ('poetry install' if manager == 'poetry' else 'pip install .'))
                if data.get('project', {}).get('requires-python'): suggestions.append(f'{rel}: Python {data["project"]["requires-python"]}')
            elif p.name == 'requirements.txt':
                languages.add('Python'); managers.add('pip'); commands.append(f'pip install -r {rel}')
            elif p.name == 'Pipfile': languages.add('Python'); managers.add('pipenv'); commands.append('pipenv install')
            elif p.name in {'.nvmrc', '.python-version'}: suggestions.append(f'{rel}: {p.read_text().strip()}')
            else: services.add('Docker'); suggestions.append(f'Docker configuration detected: {rel}')
        except (ValueError, OSError) as exc: issues.append(f'{rel}: manifest could not be parsed.')
    return dict(requirements={'Operating System': 'Not verified; inspect platform-specific dependencies', 'Language': ', '.join(sorted(languages)) or 'Unknown',
        'Package Manager': ', '.join(sorted(managers)) or 'Unknown', 'Required Services': ', '.join(sorted(services)) or 'None detected'},
        issues=issues, suggestions=suggestions, commands='\n'.join(commands), manifests=manifests,
        limitations=['Manifest inspection only. Installation and runtime behavior have not been tested.'])
