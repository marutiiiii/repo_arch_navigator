# Verification record

Verified locally on 31 October 2026 (Windows, Python 3.12.6):

- Backend: 20 `unittest` tests passed, including import resolution, aliases, cycles, unused declarations, citations, job success/failure, OAuth state, session isolation, path containment and deleted-dependency impact.
- Frontend: 5 Vitest tests passed for snapshot request contracts, failed-job handling, preference recovery and rule validation.
- TypeScript: `npm run typecheck` passed.
- Production bundle: `npm run build` passed; routes are split into separate chunks.
- ESLint: no errors; 9 pre-existing-style Fast Refresh warnings remain in shared component/hook export modules. The graph `any` warnings and empty-interface warnings were fixed.
- Whitespace: `git diff --check` passed.
- Self-analysis: 128 indexed files, 185 resolved edges, no unresolved imports at verification time. File counts naturally change as project files are added.
- Live public GitHub integration: fetched `pallets/itsdangerous` at `672971d66a2ef9f85151e53283113f33d642dabd`, indexed 40 eligible files, resolved 32 edges, and compared the latest commit (one changed file).
- Synthetic evaluation: `npm run evaluate` produced `evaluation-results.json` for four labeled fixtures. This is not a real-world benchmark or an AI-answer accuracy measurement.

The installed host Python environment emits a requests dependency-version warning. Use the documented isolated virtual environment for reproducibility. Vite reports an outdated Browserslist dataset; this did not prevent the build.

Not verified: live OAuth exchange, live Gemini answer quality, Docker image build/deployment, or a student usability study. OAuth and AI behavior were tested with mocks. Browser visual QA was attempted, but automatic approval review denied Google Chrome access because Computer Use was not approved for that application.

The code intentionally retains the supported-scope limitations in `FINAL_YEAR_GUIDE.md`. Function-level impact, arbitrary language/framework coverage, calibrated confidence probabilities and a distributed production worker system are not claimed.
