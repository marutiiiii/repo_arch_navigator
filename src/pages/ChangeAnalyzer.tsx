import { useEffect, useMemo, useState } from "react";
import * as Diff2Html from "diff2html";
import "diff2html/bundles/css/diff2html.min.css";
import { createTwoFilesPatch } from "diff";
import { SectionHeader } from "@/components/SectionHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ImpactGraph } from "@/components/repo/ImpactGraph";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { getChanges, getScanHistory, type ChangeAnalysis, type ScanSummary } from "@/lib/api";

type Mode = "commits" | "code";
export default function ChangeAnalyzer() {
  const { result } = useRepoAnalysis();
  const [mode, setMode] = useState<Mode>("commits");
  const [base, setBase] = useState("");
  const [target, setTarget] = useState("");
  const [comparison, setComparison] = useState({base:"", target:""});
  const [data, setData] = useState<ChangeAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [history, setHistory] = useState<ScanSummary[]>([]);
  const [historyError, setHistoryError] = useState("");
  const repoUrl = result?.repo_url;
  const snapshotId = result?.snapshot_id;
  useEffect(() => {
    if (!repoUrl || mode !== "commits") return;
    let active = true;
    setData(null); setLoading(true); setError("");
    getChanges(repoUrl, comparison.base, comparison.target).then(value => {if (active) setData(value);})
      .catch(e => {if (active) setError(e instanceof Error ? e.message : "Comparison failed.");})
      .finally(() => {if (active) setLoading(false);});
    return () => {active = false;};
  }, [repoUrl, snapshotId, mode, comparison]);
  useEffect(() => {
    if (!repoUrl) return;
    let active = true;
    getScanHistory(repoUrl).then(value => {if (active) setHistory(value.scans);})
      .catch(e => {if (active) setHistoryError(e instanceof Error ? e.message : "History unavailable.");});
    return () => {active = false;};
  }, [repoUrl, snapshotId]);
  const patch = mode === "code" ? createTwoFilesPatch("Previous", "Current", before, after) : data?.diff_raw;
  const diffHtml = useMemo(() => {
    try { return patch ? Diff2Html.html(patch, {drawFileList:true, matching:"lines", outputFormat:"side-by-side"}) : ""; }
    catch { return ""; }
  }, [patch]);
  return <div className="space-y-6 pb-10">
    <SectionHeader title="Change Analyzer" description="Compare commits or paste code to review changes and their evidence." />
    <div role="group" aria-label="Comparison mode" className="flex flex-wrap gap-2"><Button variant={mode === "commits" ? "default" : "outline"} aria-pressed={mode === "commits"} onClick={() => setMode("commits")}>Compare commits</Button><Button variant={mode === "code" ? "default" : "outline"} aria-pressed={mode === "code"} onClick={() => setMode("code")}>Compare code</Button></div>
    {mode === "code" ? <section className="space-y-3"><h2 className="text-lg font-semibold">Manual comparison</h2><div className="grid gap-3 lg:grid-cols-2"><label className="space-y-2 text-sm font-medium">Previous code<Textarea aria-label="Previous code" value={before} onChange={e => setBefore(e.target.value)} className="min-h-48 font-mono text-sm" /></label><label className="space-y-2 text-sm font-medium">Current code<Textarea aria-label="Current code" value={after} onChange={e => setAfter(e.target.value)} className="min-h-48 font-mono text-sm" /></label></div>{before || after ? <details open className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Code diff</summary><div className="mt-3 overflow-x-auto" dangerouslySetInnerHTML={{__html:diffHtml}} /></details> : <p className="text-sm text-muted-foreground">Paste both versions to see their differences.</p>}</section> : <>
      {!repoUrl ? <p>Analyze a repository before comparing commits.</p> : <>
        <form className="rounded-lg border bg-card p-4 space-y-3" onSubmit={e => {e.preventDefault(); setComparison({base:base.trim(), target:target.trim()});}}><h2 className="font-semibold">Compare repository commits</h2><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm">Base commit<Input aria-label="Base commit" placeholder="Defaults to target?s parent" value={base} onChange={e => setBase(e.target.value)} className="font-mono text-sm" /></label><label className="space-y-1 text-sm">Target commit<Input aria-label="Target commit" placeholder="Defaults to analyzed commit" value={target} onChange={e => setTarget(e.target.value)} className="font-mono text-sm" /></label></div><Button type="submit" disabled={loading}>Compare commits</Button></form>
        {loading && <p role="status">Comparing snapshots?</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data && !loading && <><section className="rounded-lg border bg-card p-4 space-y-2"><h2 className="text-lg font-semibold">Comparison summary</h2><p className="text-sm break-words">{data.commit.message} ? {data.commit.author}</p><p className="font-mono text-xs text-muted-foreground break-all">{data.base_commit?.slice(0, 12) || "No base"} ? {data.target_commit.slice(0, 12)}</p><div className="flex flex-wrap gap-3 text-sm"><span>{data.stats.modified} files changed</span><span>{data.stats.added} lines added</span><span>{data.stats.removed} lines removed</span></div></section>
          <section className="space-y-3"><h2 className="text-lg font-semibold">Key findings</h2>{data.new_cycles.length > 0 ? <p className="rounded-md border p-3 text-sm">New cycles: {data.new_cycles.map(c => c.join(" ? ")).join("; ")}</p> : <p className="text-sm text-muted-foreground">No new resolved dependency cycles found.</p>}
            <div className="grid gap-3 sm:grid-cols-2">{data.architecture_timeline?.map(point => <div key={point.commit} className="rounded-md border p-3 text-sm"><p className="font-mono">{point.commit.slice(0, 12)}</p><p>{point.files} files ? {point.dependencies} dependencies ? {point.cycles} cycles ? {point.violations} rule violations</p></div>)}</div>
            <h3 className="font-medium">Suggested tests</h3><p className="text-sm text-muted-foreground">Based on resolved imports; tests have not been run.</p>{!data.recommended_tests?.length && <p className="text-sm">No tests identified from the dependency graph.</p>}{data.recommended_tests?.map(test => <div key={test.file} className="rounded-md border p-3 text-sm"><strong className="break-all font-mono">{test.file}</strong><p>{test.reason}</p>{test.evidence.map((item,i) => <p key={i} className="break-all text-xs text-muted-foreground">{item.evidence_snapshot}: {item.path.join(" ? ")}</p>)}</div>)}
          </section>
          <details className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Impact graph</summary><div className="mt-3"><ImpactGraph changed={data.changed_files} paths={data.impacts.flatMap(item => item.evidence.map(e => e.path))} /></div></details>
          <details className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Code diff</summary><div className="mt-3 overflow-x-auto" dangerouslySetInnerHTML={{__html:diffHtml}} /><details className="mt-3"><summary className="cursor-pointer text-sm">Raw unified diff</summary><pre className="mt-2 max-h-80 overflow-auto text-xs">{data.diff_raw || "No textual diff available."}</pre></details></details>
          <details className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Scope and limitations</summary><ul className="mt-2 list-disc pl-5 text-sm">{data.limitations.map(item => <li key={item}>{item}</li>)}</ul></details>
        </>}
        <details className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Saved scan history ({history.length})</summary>{historyError && <p role="alert">{historyError}</p>}{!history.length && !historyError && <p className="mt-2 text-sm text-muted-foreground">No saved scans yet.</p>}<div className="mt-3 space-y-2">{history.map((item,i) => <div key={`${item.commit}-${i}`} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm"><div><p>{new Date(item.scanned_at*1000).toLocaleString()} ? <span className="font-mono">{item.commit.slice(0,8)}</span></p><p className="text-muted-foreground">{item.files} files ? {item.dependencies} dependencies ? {item.violations} violations</p></div><div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => setBase(item.commit)}>Use as base</Button><Button size="sm" variant="outline" onClick={() => setTarget(item.commit)}>Use as target</Button></div></div>)}</div></details>
      </>}
    </>}
  </div>;
}
