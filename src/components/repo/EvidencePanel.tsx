import { useEffect, useState } from "react";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { getImpact, ImpactPath } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { ImpactGraph } from "./ImpactGraph";

export function EvidencePanel({ selectedFile }: { selectedFile?: string }) {
  const { result } = useRepoAnalysis();
  const [impacts, setImpacts] = useState<ImpactPath[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setImpacts([]); setError("");
    if (!result || !selectedFile) return;
    let active = true; setLoading(true);
    getImpact(result.repo_url, selectedFile).then(data => { if (active) setImpacts(data.impacts); })
      .catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [result, selectedFile]);
  if (!result) return null;
  const sourceUrl = (file: string, line?: number) => `${result.repo_url}/blob/${result.commit}/${file.split("/").map(encodeURIComponent).join("/")}${line ? `#L${line}` : ""}`;
  return <Card><CardContent className="p-4 space-y-4 text-sm">
    <div><h2 className="font-semibold">Analysis evidence</h2><p className="font-mono text-xs">Commit {result.commit} · {result.entry_points.length} inferred entry points</p></div>
    <div><h3 className="font-medium">Potential change impact {selectedFile && `— ${selectedFile}`}</h3>
      {!selectedFile && <p className="text-muted-foreground">Select a file in the graph or tree to trace its dependents.</p>}
      {loading && <p role="status">Tracing dependencies…</p>}
      {error && <p role="alert">{error}</p>}
      {selectedFile && !loading && !error && impacts.length === 0 && <p>No dependents found through resolved imports.</p>}
      {selectedFile && !loading && !error && <ImpactGraph changed={[selectedFile]} paths={impacts.map(i => i.path)} />}
      <div className="max-h-64 overflow-auto space-y-2">{impacts.map(item => <div key={item.file} className="border rounded p-2">
        <a className="underline" href={sourceUrl(item.file)} target="_blank" rel="noreferrer">{item.file}</a> · {item.depth === 1 ? "direct" : "indirect"}{item.is_test ? " · test" : ""}
        <p className="font-mono text-xs break-all">{item.path.join(" → ")}</p>
      </div>)}</div><p className="text-xs text-muted-foreground">Each arrow means “imports”. Potential impact does not prove a runtime failure.</p>
    </div>
    <details><summary>Architecture violations ({result.architecture_violations.length})</summary>
      {result.architecture_violations.map((v, i) => <p key={i}><a className="underline" href={sourceUrl(v.source, v.line)} target="_blank" rel="noreferrer">{v.source}:{v.line}</a> → {v.target} — {v.rule}</p>)}
      <p className="text-muted-foreground">Configure forbidden dependency patterns in Settings and re-scan or check them there.</p>
    </details>
    <details><summary>Circular dependency groups ({result.circular_dependencies.length})</summary>{result.circular_dependencies.map((cycle, i) => <p key={i}>{cycle.join(", ")}</p>)}</details>
    <details><summary>Unresolved imports ({result.unresolved_imports.length}) and parse warnings ({result.warnings.length})</summary>
      {result.unresolved_imports.map((r, i) => <p key={i}>{r.source}:{r.line} — {r.specifier}</p>)}
      {result.warnings.map((w, i) => <p key={i}>{w.file}:{w.line} — {w.message}</p>)}
    </details>
    <details><summary>Supported scope and limitations</summary><ul className="list-disc pl-5">{result.limitations.map(l => <li key={l}>{l}</li>)}</ul></details>
  </CardContent></Card>;
}
