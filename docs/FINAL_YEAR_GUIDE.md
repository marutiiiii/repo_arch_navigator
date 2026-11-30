# Final-year submission guide

## Positioning

Suggested title: **CODEMIRE: Evidence-Based Change Impact Analysis and Codebase Onboarding**.

Research question: does adding resolved dependency context improve source retrieval and help students assess potential change impact compared with lexical retrieval alone?

The contribution is an inspectable pipeline combining commit-pinned source evidence, dependency resolution, base/target impact paths and architecture constraints. Do not claim that repository chat, dependency analysis or change-impact analysis was invented here. Related systems to discuss include [Sourcegraph context retrieval](https://sourcegraph.com/docs/cody/core-concepts/context) and [Knip's analysis model](https://knip.dev/explanations/how-knip-works). A complete literature review still requires reading and comparing research papers relevant to the department rubric.

## Architecture

```mermaid
flowchart TD
  UI[React interface] --> API[Flask JSON API]
  API --> Jobs[Bounded background executor]
  Jobs --> Git[Public GitHub fetch with limits]
  Git --> Snap[Immutable commit snapshots]
  Snap --> Parse[Python AST / TypeScript compiler]
  Parse --> Graph[Shared graph with source evidence]
  Graph --> Impact[Base and target impact paths]
  Graph --> Rules[Forbidden imports and cyclic groups]
  Graph --> Unused[Reachability and declaration candidates]
  Graph --> Retrieve[Chunk retrieval and graph expansion]
  Retrieve --> AI[Optional Gemini explanations]
  API --> State[SQLite job and session metadata]
  Impact --> UI
  Rules --> UI
  Unused --> UI
  AI --> UI
```

An edge `A → B` means A imports B, not that A calls B or runs before B. Reverse breadth-first search returns a shortest import path from each potentially affected file to the changed file. Comparing both versions keeps dependencies removed by a change in the evidence. Cycles are strongly connected groups, not enumerations of every possible cycle. Importance scores count unique incoming file dependencies and are labeled import centrality.

## Reproducible evaluation

Run `npm run evaluate`. The saved JSON includes synthetic dependency and impact labels, precision/recall, source retrieval results and timings. These small fixtures test behavior; they do not establish generalization. Preserve the output with your submitted code version and record Node/Python versions and machine specifications.

For a defensible experiment:

1. Choose 5–10 public Python/JS/TS repositories of varied sizes and styles. Pin exact commit SHAs; record licenses and selection criteria.
2. Independently label a sample of dependencies and 15–20 change cases. Review both removed and added relationships. Resolve disagreements with a second reviewer.
3. Write 30–50 code-understanding questions with reference answers and supporting path/line ranges. Keep a held-out set; do not tune retrieval against it.
4. Compare the approximate prefix baseline, chunk-only keyword retrieval, and chunk-plus-graph retrieval. Keep repository snapshots, question wording, context budget and model fixed.
5. Report dependency precision/recall; impact precision/recall against the manually defined static-impact set; retrieval recall@budget; unsupported answer claims; citation correctness; latency and memory. Do not use test co-change as proof that a test was affected.
6. For answers, use a blinded rubric: correct, partially correct, unsupported, incorrect, or appropriate abstention. Source-ID validation alone is not citation correctness.
7. Run a small voluntary student study. Counterbalance baseline/tool order and repository difficulty. Report actual participant counts, task completion time, accuracy, assistance required and limitations. Do not fabricate participant results.

Suggested question families (create concrete questions for each chosen repository): entry points; API registration; frontend state; configuration loading; authentication callback; input validation; exception handling; persistence; module exports; circular groups; test coverage references; potential consequences of changing/deleting a module; unresolved dependencies; architecture-rule violations. Include questions the available evidence cannot answer.

Record your annotations as JSON:

```json
{
  "repository": "https://github.com/owner/repository",
  "commit": "exact SHA",
  "question": "What validates the incoming request?",
  "reference_answer": "Manually reviewed answer",
  "evidence": [{"path": "src/handler.ts", "start_line": 10, "end_line": 25}],
  "reviewers": ["reviewer identifier"],
  "split": "held-out"
}
```

## Demonstration script

1. Analyze a small public repository or use a previously analyzed cached snapshot.
2. Show its exact commit and the supported-language limitations.
3. Drill into a subsystem, select a file and follow direct/indirect impact paths. Show a source link.
4. Compare two commit SHAs, including a deletion if available. Explain why base-graph evidence matters.
5. Add a forbidden source/target dependency rule in Settings. Check the active snapshot and open its reported source line.
6. Review an unused candidate, explicitly explaining dynamic/external-usage uncertainty.
7. Ask a question, open its commit-pinned citation, then ask an unsupported question to discuss abstention limitations.
8. Export the JSON and show automated tests plus the evaluation artifact.

## Submission report outline

Problem statement and scope; related work; requirements and supported-language matrix; architecture and data representation; dependency resolution; impact/cycle/rule algorithms; retrieval design; security and deployment; evaluation protocol; measured results; threats to validity; screenshots and demonstration; future work.

## Honest limitations and further research

- File-level impact is implemented. Function-level impact, a scope-complete symbol graph, runtime tracing and proof of behavioral change are not implemented.
- Unused findings use inferred roots and conservative name references. Framework/plugin discovery, public APIs and reflection can invalidate candidates. Do not auto-delete them.
- Nearest TS configuration aliases are supported; inherited/package-based configurations, monorepo package linking and all framework conventions are not fully modeled.
- Python import resolution covers common layouts but not arbitrary import hooks, namespace package configurations or runtime `sys.path` mutation.
- No repository installation or execution is performed. Compatibility is manifest inspection only.
- Citation IDs are checked; semantic entailment is not automatically guaranteed. AI remains optional and is tested with mocks unless real credentials are supplied.
- Snapshot storage is bounded by capacity, without TTL eviction. Production-scale distributed jobs, rate limiting and cache lifecycle operations need dedicated infrastructure.
- Live OAuth, cloud AI, deployment performance and the human study require actual provider configuration/participants. Synthetic results and unit tests must not be presented as substitutes.
