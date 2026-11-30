import { useEffect, useMemo, useState } from "react";
import { getOwnership, type OwnershipModule, type OwnershipReport } from "@/lib/api";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/SectionHeader";

type SortKey = "hotspot_score" | "concentration" | "file_touches" | "module";
const percent = (share: number) => `${Math.round(share * 100)}%`;
function FactorBar({ label, value }: {label: string; value: number}) {
  return <div className="space-y-1 text-sm"><div className="flex justify-between"><span>{label}</span><span>{percent(value)}</span></div><div className="h-2 rounded-full bg-muted" role="img" aria-label={`${label}: ${percent(value)}`}><div className="h-full rounded-full bg-primary" style={{width:percent(value)}} /></div></div>;
}

export default function OwnershipMap() {
  const { result } = useRepoAnalysis();
  const repoUrl = result?.repo_url;
  const snapshotId = result?.snapshot_id;
  const [report, setReport] = useState<OwnershipReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState("");
  const [sort, setSort] = useState<SortKey>("hotspot_score");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!repoUrl) return;
    let active = true;
    setReport(null); setError(""); setLoading(true);
    getOwnership(repoUrl).then(data => { if (active) setReport(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load ownership activity."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [repoUrl, snapshotId, reload]);

  const modules = useMemo(() => {
    if (!report) return [];
    const matching = report.modules.filter(m => m.module.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!person || m.contributors.some(c => c.name === person)));
    return matching.sort((a, b) => sort === "module" ? a.module.localeCompare(b.module) : b[sort] - a[sort] || a.module.localeCompare(b.module));
  }, [report, query, person, sort]);
  const selected = report?.contributors.find(c => c.name === person);

  if (!result) return <div className="space-y-3"><SectionHeader title="Ownership Map" description="Recent Git activity by module." /><p>Analyze a repository to see contributor activity.</p></div>;
  return <div className="space-y-6 pb-10">
    <SectionHeader title="Ownership Map" description="Recent Git activity by module. These estimates do not measure expertise." />
    {loading && <p role="status">Loading ownership activity…</p>}
    {error && <div role="alert" className="space-y-2"><p>{error}</p><Button onClick={() => setReload(v => v + 1)}>Retry</Button></div>}
    {report && <>
      <section className="rounded border p-4 space-y-2 text-sm" aria-label="Coverage">
        <p><strong>Analyzed commit:</strong> <code>{report.commit.slice(0, 12)}</code></p>
        <p><strong>Requested:</strong> {new Date(report.coverage.requested_since).toLocaleDateString()} to {new Date(report.coverage.requested_until).toLocaleDateString()} (90 days)</p>
        <p><strong>Oldest inspected commit:</strong> {report.coverage.oldest_inspected_commit ? new Date(report.coverage.oldest_inspected_commit).toLocaleDateString() : "none"}</p>
        <p><strong>Oldest available commit:</strong> {report.coverage.oldest_available_commit ? new Date(report.coverage.oldest_available_commit).toLocaleDateString() : "unknown because the commit limit was reached"}</p>
        <p><strong>Analyzed:</strong> {report.coverage.commits_inspected} commits and {report.coverage.file_events} indexed file touches.</p>
        {!report.coverage.complete && <p role="note" className="text-amber-600">Partial coverage: analyzed Git history does not establish the full 90-day window{report.coverage.commit_limit_reached ? "; the commit limit was reached" : ""}.</p>}
      </section>
      <section aria-label="Repository summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[["Active contributors", report.summary.active_contributors], ["Concentrated modules", report.summary.concentrated_modules],
          ["High-risk hotspots", report.summary.high_risk_hotspots], ["Estimated bus factor", report.summary.estimated_bus_factor]].map(([label, value]) =>
          <div key={label} className="rounded-lg border bg-card p-4"><p className="text-sm text-muted-foreground">{label}</p><strong className="text-2xl">{value}</strong></div>)}
      </section>
      {!report.modules.length && <p role="status">No indexed file changes were found in the available 90-day history.</p>}
      {!!report.modules.length && <>
        <div className="flex flex-wrap gap-3">
          <Input aria-label="Search modules" placeholder="Search modules" value={query} onChange={e => setQuery(e.target.value)} className="max-w-xs" />
          <select aria-label="Filter contributor" value={person} onChange={e => setPerson(e.target.value)} className="rounded border bg-background px-3 py-2"><option value="">All contributors</option>{report.contributors.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
          <select aria-label="Sort modules" value={sort} onChange={e => setSort(e.target.value as SortKey)} className="rounded border bg-background px-3 py-2">
            <option value="hotspot_score">Hotspot score</option><option value="concentration">Concentration</option><option value="file_touches">Activity</option><option value="module">Module name</option>
          </select>
        </div>
        <section aria-label="Module ownership" className="space-y-3"><h2 className="text-lg font-semibold">Module ownership</h2>
          {!modules.length ? <p>No modules match these filters.</p> : <><div className="grid gap-3 md:hidden">{modules.map(m => <article key={m.module} className="rounded-lg border bg-card p-4 space-y-2 text-sm"><h3 className="break-all font-semibold font-mono">{m.module}</h3><p>{m.contributors.slice(0,3).map(c => `${c.name} ${percent(c.share)}`).join(", ")}</p><FactorBar label="Leading activity share" value={m.concentration} /><p className="text-muted-foreground">{m.contributor_count} contributors · {m.file_touches} touches · {m.churn_lines} changed lines</p><p>Hotspot score: {m.hotspot_score}</p></article>)}</div><div className="hidden overflow-x-auto md:block"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Module</th><th className="p-2">Leading contributors</th><th className="p-2">Contributors</th><th className="p-2">Activity</th><th className="p-2">Churn</th><th className="p-2 min-w-36">Concentration</th><th className="p-2">Hotspot</th></tr></thead><tbody>{modules.map(m =>
            <tr key={m.module} className="border-b align-top"><td className="p-2 font-medium font-mono break-all">{m.module}</td><td className="p-2">{m.contributors.slice(0, 3).map(c => `${c.name} ${percent(c.share)}`).join(", ")}</td><td className="p-2">{m.contributor_count}</td><td className="p-2">{m.file_touches} touches / {m.commits} commits</td><td className="p-2">{m.churn_lines} lines</td><td className="p-2"><FactorBar label="Leading share" value={m.concentration} /></td><td className="p-2">{m.hotspot_score}</td></tr>)}</tbody></table></div></>}
        </section>
        <section aria-label="Hotspot ranking" className="space-y-2"><h2 className="font-semibold">Hotspot ranking</h2><p className="text-sm text-muted-foreground">Risk combines activity, churn, architectural importance and concentration. Concentration alone does not make a hotspot.</p>
          {report.hotspots.map((m: OwnershipModule) => <details key={m.module} className="rounded-lg border bg-card p-4"><summary className="cursor-pointer font-medium break-all">{m.module} · score {m.hotspot_score}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><FactorBar label="Activity volume" value={m.hotspot_factors.activity} /><FactorBar label="Changed lines" value={m.hotspot_factors.churn} /><FactorBar label="Architectural importance" value={m.hotspot_factors.importance} /><FactorBar label="Ownership concentration" value={m.hotspot_factors.concentration} /></div><p className="mt-3 text-sm text-muted-foreground">Importance uses incoming imports and entry points: {m.architectural_importance}.</p></details>)}
        </section>
        {selected && <section aria-label="Contributor details" className="space-y-2"><h2 className="font-semibold">{selected.name}: most active modules</h2>
          {selected.modules.map(m => <details key={m.module} className="rounded border p-3"><summary>{m.module} — {m.file_touches} file touches</summary><ul>{m.files.map(f => <li key={f.file}>{f.file} ({f.touches})</li>)}</ul></details>)}
          <h3 className="font-medium">Recent file changes</h3><ul>{selected.recent_changes.map((c, i) => <li key={`${c.commit}-${c.file}-${i}`}>{new Date(c.date).toLocaleDateString()} · {c.file} · {c.lines_changed} lines · {c.commit.slice(0, 8)}</li>)}</ul>
        </section>}
      </>}
      <details className="text-sm"><summary>How these estimates are calculated</summary><p>{report.methodology.activity}</p><p>{report.methodology.concentration}</p><p>{report.methodology.bus_factor}</p><p>{report.methodology.hotspot}</p><ul>{report.methodology.limitations.map(l => <li key={l}>{l}</li>)}</ul></details>
    </>}
  </div>;
}
