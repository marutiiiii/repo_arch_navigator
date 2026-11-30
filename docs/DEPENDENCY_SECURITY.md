# Dependency security verification — 2026-11-03

The frontend npm audit, backend parser npm audit, and Python requirements audit report zero known vulnerabilities at the time of this check. This is dependency advisory coverage, not a full application security assessment.

Updated Vite to 8.3.5, Vitest to 5.1.0, React Router to 7.18.5, ESLint to 10, and their supporting packages. Node 22.12+ is required; Docker and deployment use Node 22. The minimatch override to version 11.0.1 or newer addresses GHSA-g3hv-75wg-m249; lint, tests, and production compilation verify the affected tooling. Revisit this override when upstream packages adopt the patched major.

Python pins now include Flask 3.1.3, Flask-CORS 6.0.1, Requests 2.33.0, python-dotenv 1.2.2, and Gunicorn 22.0.0. Python checks ran in the isolated `backend/.venv-security` environment. Existing processes or other virtual environments must install the updated requirements and restart to use them.

Validation: 24 backend tests, 7 frontend tests, TypeScript checking, and production build pass. ESLint has zero errors and five existing Fast Refresh warnings. The existing Hooks lint checks remain enabled; newly introduced React Compiler rules are outside this dependency migration.

CI runs npm audits for both manifests and pip-audit for backend requirements. Dependency lockfiles reproduce the npm resolution. Python transitive packages are resolved at installation and audited in CI.

Recheck with `npm audit`, `npm audit --prefix backend`, and `python -m pip_audit -r backend/requirements.txt`. No deployment or OAuth verification was performed.
