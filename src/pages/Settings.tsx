import { useState } from "react";
import { SectionHeader } from "@/components/SectionHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getPreferences, validRules, checkRules, type ArchitectureRule, type Preferences, type Violation } from "@/lib/api";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";

export default function Settings() {
  const { result } = useRepoAnalysis();
  const [mode, setMode] = useState<Preferences["retrieval_mode"]>(() => getPreferences().retrieval_mode);
  const [rules, setRules] = useState<ArchitectureRule[]>(() => getPreferences().rules);
  const [text, setText] = useState(() => JSON.stringify(getPreferences().rules, null, 2));
  const [advanced, setAdvanced] = useState(false);
  const [message, setMessage] = useState("");
  const [violations, setViolations] = useState<Violation[]>([]);
  const [busy, setBusy] = useState(false);
  function updateRule(index: number, field: keyof ArchitectureRule, value: string) {
    setRules(current => current.map((rule, i) => i === index ? {...rule, [field]:value} : rule));
  }
  function switchMode() {
    if (advanced) {
      try {
        const parsed = JSON.parse(text);
        if (!validRules(parsed)) throw new Error("Use an array of up to 30 rules, each with name, source and target strings.");
        setRules(parsed);
      } catch (e) { setMessage(e instanceof Error ? e.message : "Invalid JSON"); return; }
    } else setText(JSON.stringify(rules, null, 2));
    setMessage(""); setAdvanced(!advanced);
  }
  async function save(run: boolean) {
    setMessage(""); setViolations([]); setBusy(true);
    try {
      const next = advanced ? JSON.parse(text) : rules;
      if (!validRules(next)) throw new Error("Use an array of up to 30 rules, each with name, source and target strings.");
      localStorage.setItem("navigator-preferences", JSON.stringify({ retrieval_mode: mode, rules: next }));
      if (run && result) {
        try { const data = await checkRules(result.repo_url, next); setViolations(data.violations); setMessage(`Saved. ${data.violations.length} violations in the active snapshot.`); }
        catch (e) { setMessage(`Preferences saved, but repository check failed: ${e instanceof Error ? e.message : "Service unavailable"}`); }
      } else setMessage("Saved in this browser. Re-scan to update the architecture report.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not save preferences"); }
    finally { setBusy(false); }
  }
  return <div className="max-w-3xl space-y-6 pb-10">
    <SectionHeader title="Analysis settings" description="Choose answer retrieval and define forbidden dependencies." />
    <label className="block space-y-2 text-sm font-medium"><span>Answer retrieval</span><select aria-label="Answer retrieval" value={mode} onChange={e => setMode(e.target.value as Preferences["retrieval_mode"])} className="block min-h-10 w-full rounded-md border bg-background px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><option value="graph">Source chunks with dependency expansion</option><option value="keyword">Source chunks with keyword matching</option></select></label>
    <section className="space-y-3 rounded-lg border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Architecture rules</h2><p className="text-sm text-muted-foreground">Report imports from a source glob into a forbidden target glob. Paths are repository relative; * matches slashes.</p></div><Button variant="outline" size="sm" onClick={switchMode}>{advanced ? "Use rule builder" : "Advanced JSON"}</Button></div>
      {advanced ? <label className="block space-y-2 text-sm"><span>Architecture rules (JSON)</span><Textarea aria-label="Architecture rules" value={text} onChange={e => setText(e.target.value)} className="min-h-64 font-mono text-sm" /></label> : <div className="space-y-3">
        {!rules.length && <p className="text-sm text-muted-foreground">No forbidden dependencies configured.</p>}
        {rules.map((rule, i) => <div key={i} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"><label className="text-sm">Name<Input aria-label={`Rule ${i + 1} name`} value={rule.name} onChange={e => updateRule(i,"name",e.target.value)} placeholder="No UI to database" /></label><label className="text-sm">Source glob<Input aria-label={`Rule ${i + 1} source`} value={rule.source} onChange={e => updateRule(i,"source",e.target.value)} placeholder="src/ui/*" className="font-mono" /></label><label className="text-sm">Forbidden target<Input aria-label={`Rule ${i + 1} target`} value={rule.target} onChange={e => updateRule(i,"target",e.target.value)} placeholder="src/db/*" className="font-mono" /></label><Button type="button" variant="outline" size="sm" className="sm:mt-5" onClick={() => setRules(current => current.filter((_, index) => index !== i))} aria-label={`Remove rule ${i + 1}`}>Remove</Button></div>)}
        <Button type="button" variant="outline" size="sm" disabled={rules.length >= 30} onClick={() => setRules(current => [...current,{name:"",source:"",target:""}])}>Add rule</Button>
      </div>}
    </section>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void save(false)}>Save preferences</Button><Button variant="outline" disabled={!result || busy} onClick={() => void save(true)}>Save and check active repository</Button></div>
    <p role="status" className="text-sm">{message}</p>
    {!!violations.length && <section className="space-y-2"><h2 className="font-semibold">Rule violations</h2>{violations.map((v,i) => <div key={`${v.source}-${v.target}-${i}`} className="rounded border p-3 text-sm"><strong>{v.rule}</strong><p className="font-mono break-all">{v.source}:{v.line} ? {v.target}</p></div>)}</section>}
    <p className="text-sm text-muted-foreground">AI credentials and deployment configuration belong in backend environment variables. Source snippets are sent to Gemini only when you ask a question and AI is configured.</p>
  </div>;
}
