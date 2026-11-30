# Architecture cleanup — 2 November 2026

This audit covers the backend runtime, frontend integrations, import reachability and package usage. It does not prove the absence of all bugs or unused code under every execution path. OAuth configuration was intentionally left aside.

## Removed misleading or unused application content

- Fabricated pre-analysis file tree; users now see an empty state.
- Hardcoded `main` branch and `v2.1` badge. The header now shows the actual analyzed commit.
- Nonfunctional global search control and its unimplemented keyboard shortcut.
- Empty workflow/AI explanation response fields and their frontend sections. Alphabetically inferred entry points are no longer presented as an AI-generated reading order.
- Duplicate manifest analysis inside the main analysis response; `/compatibility` owns that responsibility.
- Empty before/after content fields in commit responses; the actual Git diff remains.
- Fixed 15%/50% progress estimates; jobs report actual lifecycle stages instead.
- 35 unused UI/score files, unused toast infrastructure, unused React Query provider, an unused stylesheet and placeholder image.
- 35 direct runtime dependencies used only by removed components/providers. npm is the retained package manager; stale Bun lockfiles were removed.
- Framework-specific architecture rules are no longer silently assumed. Users supply rules in Settings.

## Runtime responsibilities

| Module | Responsibility |
|---|---|
| `config.py` | Environment loading and validated deployment limits |
| `app.py` | HTTP validation, routes and bounded job orchestration |
| `auth.py` | OAuth and per-browser sessions |
| `storage.py` | Bounded Git transfers, immutable snapshots, metadata and model cache |
| `repository_config.py` | Bounded declarative repository conventions and rule validation |
| `model.py` | Python parsing, import resolution, shared graph and graph algorithms |
| `js_analyzer.cjs` | TypeScript compiler parsing and resolution; invoked via subprocess |
| `analysis.py` | Assemble the public report from the shared model |
| `logic.py` | File-tree formatting and explicitly inferred/overridden roles |
| `dead_code.py` | Potentially unused files/declarations with review reasons |
| `git_diff.py` | Actual Git diffs and base/target impact evidence |
| `compatibility.py` | Manifest inspection |
| `code_search.py` | Source chunking and retrieval |
| `chat.py`, `gemini.py` | Evidence-grounded prompt construction and configured AI transport |

All remaining backend runtime modules have a caller. JS helper usage is a subprocess dependency, which import-only scans cannot identify. Test fixtures and `evaluate.py` remain deliberately separate from application data.

## Flexibility

The environment example documents fetch depth/timeouts, parser limits, file limits, worker capacity, retrieval budget, cache size, CORS origins and host binding. Values are validated at startup. Fixed algorithm defaults and protocol constants are not fabricated repository results.

Repositories can contain `navigator.config.json`:

```json
{
  "entry_points": ["tools/cli.ts", "tests/*.test.ts"],
  "exclude": ["generated/*", "vendor/*"],
  "roles": {"tools/*": "CLI", "domain/*": "Domain", "adapters/*": "Infrastructure"}
}
```

Paths are repository-relative, and `*` matches slashes too. Explicit entry points replace inferred roots; omissions can produce misleading unused-code candidates, so include tests/framework roots intentionally. Roles are shown dynamically in the frontend. Exclusions cannot re-enable the built-in secret/symlink/generated-directory restrictions. The configuration is parsed as bounded JSON and never executed. Changes take effect on a new commit/snapshot. Restart the server after changing environment limits.

Role inference now uses repository-relative paths rather than temporary host paths; unrecognized files remain `Unclassified`. Import scores are measured incoming-edge counts; HIGH/MEDIUM labels use documented configurable thresholds, not calibrated risk probabilities.

Analysis schema v2 invalidates older browser-stored reports. Full nested file paths now flow from tree selection to impact analysis, fixing ambiguous basename lookups.

## Remaining limitations

Static inference remains imperfect for dynamic imports, framework discovery and public library exports. Runtime support remains Python and JS/TS; arbitrary providers/languages are not implied by configurability. Gemini remains the configured provider. Cache eviction and distributed jobs are still out of scope.

Compatible npm security updates were applied. The audit still reports vulnerabilities requiring major toolchain/router changes or upstream dependency fixes; no forced major upgrades were made in this architecture cleanup. Do not interpret passing tests as a security certification. Live OAuth and visual browser verification are not part of this pass.
