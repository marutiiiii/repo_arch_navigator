# CODEMIRE

**CODEMIRE** is an evidence-first repository intelligence platform for exploring, understanding, and assessing public GitHub codebases. It combines static dependency analysis, source-grounded questions, change-impact analysis, compatibility inspection, unused-code review, and ownership-risk reporting through a React and TypeScript interface backed by Flask.

> Static analysis identifies likely relationships and candidates. It does not prove runtime behavior, semantic correctness, or that unused code is safe to remove.

## Key capabilities

- **Repository architecture** — map Python, JavaScript, and TypeScript dependencies as repository-relative file graphs.
- **Change impact** — compare commits and trace potential reverse dependency impact for changed files.
- **Source-grounded chat** — answer repository questions with bounded source chunks and committed line references.
- **Unused-code review** — inspect files and top-level declarations that are not reachable through recognized entry points.
- **Ownership Map** — summarize 90-day contributor activity, ownership concentration, bus-factor estimates, and hotspots.
- **Compatibility inspection** — detect package-manager and runtime requirements from repository manifests.
- **Architecture rules** — validate custom forbidden dependency patterns from the Settings page.
- **Supabase persistence** — store repositories, snapshots, jobs, sessions, and scan history in environment-scoped PostgreSQL tables.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Radix UI, React Flow |
| Backend | Python 3.11+, Flask, Gunicorn |
| Database | Supabase PostgreSQL with direct, parameterized psycopg 3 access |
| Code analysis | Python AST, TypeScript compiler API, Git, custom graph algorithms |
| AI | Optional Gemini integration with source-evidence grounding |
| Authentication | Optional GitHub and Google OAuth with server-side browser sessions |
| Deployment | Vercel for the frontend, Render or a compatible WSGI host for the backend |

## Repository structure

```text
.
├── src/                    # React application
│   ├── components/         # Shared UI, graph, repository, and layout components
│   ├── context/            # Authentication and active-repository state
│   ├── layouts/            # Application shell
│   ├── lib/                # API client and utilities
│   ├── pages/              # Product screens
│   └── test/               # Vitest test suite
├── backend/
│   ├── app.py              # Flask routes and job orchestration
│   ├── config.py           # Environment loading and validated limits
│   ├── migrations/         # Local Supabase SQL migrations (excluded from Git)
│   ├── tests/              # unittest and Postgres integration tests
│   └── utils/              # Analysis, Git, storage, ownership, auth, and AI modules
├── docs/                   # Architecture, validation, security, and Supabase documentation
├── public/                 # Static assets and favicon
├── docker-compose.yml      # Local Docker development stack
└── .github/workflows/       # CI and deployment automation
```

## Requirements

- Python 3.11 or newer
- Node.js 22.12 or newer
- npm
- Git available on `PATH`
- A Supabase PostgreSQL project and runtime database credentials
- Gemini, GitHub OAuth, and Google OAuth credentials are optional

## Supabase setup

CODEMIRE uses PostgreSQL metadata for repository records, immutable snapshot references, jobs, sessions, and scan history. Repository contents and extracted snapshots remain on the backend filesystem.

Follow [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) before starting the backend. The setup process creates the schema and runtime roles, then configures local and production connections. Apply migrations with a migration administrator; runtime roles must not apply schema changes.

The backend requires:

| Variable | Purpose |
|---|---|
| `APP_ENV` | Runtime namespace: `development`, `production`, or `test` |
| `DATABASE_URL` | Backend-only PostgreSQL connection URL |
| `SECRET_KEY` | Stable Flask session secret |
| `FRONTEND_URL` | Allowed frontend origin and OAuth redirect target |
| `API_URL` | Public backend URL used in OAuth callbacks |
| `GEMINI_API_KEY` | Optional Gemini API key |
| `GEMINI_MODEL` | Optional Gemini model override |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional GitHub OAuth credentials |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional Google OAuth credentials |

Create an ignored `backend/.env` with the required environment-specific values. Environment examples and schema SQL are intentionally excluded from Git; keep a separate trusted copy of the SQL migration to initialize a fresh database. Never place database passwords or service secrets in frontend variables, source control, Docker images, or `VITE_*` settings.

## Run locally

### Frontend

```powershell
npm ci
npm run dev
```

The development server is available at `http://localhost:8080`.

### Backend

Windows PowerShell:

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -r backend/requirements.txt
# Create backend/.env locally with APP_ENV, DATABASE_URL and SECRET_KEY.
backend/.venv/Scripts/python backend/app.py
```

The API is available at `http://localhost:5000`. `GET /health` verifies database reachability and runtime-role identity.

For Linux or macOS, use `backend/.venv/bin/python` and create `backend/.env` locally.

### Docker

```powershell
# Create backend/.env locally before starting Docker.
docker compose up --build
```

Docker is currently configured for local development, not hardened production deployment.

## Analysis workflow

1. Enter a public GitHub repository URL or connect GitHub OAuth to list public repositories.
2. Submit an analysis job. CODEMIRE fetches bounded Git history and pins a repository commit.
3. Explore the dependency graph, inferred roles, file tree, and selected-file impact evidence.
4. Compare commits or paste a manual code diff in the Change Analyzer.
5. Review runtime requirements, unused-code candidates, and ownership concentration.
6. Ask repository-specific questions with optional Gemini assistance.
7. Configure architecture rules and retrieval behavior in Settings.

## API overview

| Endpoint | Description |
|---|---|
| `GET /health`, `GET /capabilities` | Database health and supported analysis scope |
| `POST /jobs`, `GET /jobs/<id>` | Submit and poll repository analysis jobs |
| `POST /analyze` | Synchronous repository analysis |
| `POST /impact` | Reverse dependency and potential-impact paths |
| `POST /changes` | Compare two commit references or the analyzed commit and parent |
| `POST /architecture-rules` | Evaluate forbidden dependency rules |
| `POST /ask` | Evidence-grounded repository question answering |
| `POST /compatibility` | Manifest-derived runtime requirements |
| `POST /dead-code` | Potentially unused file and declaration candidates |
| `POST /ownership` | Recent contributor activity and hotspot analysis |
| `POST /file-content` | Read an indexed file from an immutable snapshot |
| `GET /auth/me`, `POST /auth/logout` | Browser-session status and logout |
| `POST /scan-history` | Saved scan summaries for a repository |

All mutation and analysis endpoints that accept JSON require `Content-Type: application/json`. Analysis jobs and model caches are process-local; restart or redeploy behavior is documented in [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).

## Verification

```powershell
npm run typecheck
npm run lint
npm test
npm run test:backend
npm run build
npm run evaluate
```

Fast backend tests use mocked providers and temporary repositories. PostgreSQL integration tests are opt-in and require a separate disposable local database. Never point destructive integration setup at development or production Supabase credentials.

- [Validation record](docs/VALIDATION.md)
- [Architecture audit](docs/ARCHITECTURE_AUDIT.md)
- [Supabase setup](docs/SUPABASE_SETUP.md)
- [Dependency and security notes](docs/DEPENDENCY_SECURITY.md)
- [Evaluation protocol and project guide](docs/FINAL_YEAR_GUIDE.md)

## Deployment

### Frontend

Build and deploy with Vercel. Set `VITE_API_URL` to the public backend URL. The browser must be allowed by the backend CORS configuration.

### Backend

Deploy as a Gunicorn WSGI service behind one worker as configured in `backend/Procfile`. Set `APP_ENV=production`, the production PostgreSQL URL, a unique stable `SECRET_KEY`, frontend/API URLs, and optional provider credentials in the backend host’s secret environment settings.

Apply the versioned SQL migration before starting the production backend. Backend filesystem snapshots are ephemeral on a host without persistent storage; re-run affected analyses after such resets.

## Known limitations

- Static analysis cannot prove runtime execution, call behavior, or breaking changes.
- Dynamic imports, framework discovery, external package exports, inherited TypeScript configuration, and runtime-generated modules may be incomplete.
- Ownership Map measures Git activity and churn, not expertise or staffing availability.
- Gemini answers are evidence-grounded but require human review.
- Job executors and in-memory model caches are local to a backend process, not distributed.
- Public repository analysis does not execute repository hooks or application code.

## Security notes

- Keep database credentials and OAuth/Gemini secrets in backend environment configuration.
- Database runtime roles are role-scoped and protected by application environment checks and PostgreSQL RLS.
- Repository archives are bounded and inspected for unsafe archive paths.
- Git and parser operations use bounded files, bytes, history depth, and timeouts.
- Analyze public repositories only unless authentication and access controls are explicitly extended.

## License

Add the project license before redistributing CODEMIRE or publishing a distributable release.
