import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Github, Loader2, AlertCircle, FolderTree } from "lucide-react";
import { SectionHeader } from "@/components/SectionHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { analyzeRepo } from "@/lib/api";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { useAuth } from "@/context/AuthContext";

export default function Dashboard() {
  const navigate = useNavigate();
  const { result, setResult, isLoading, setIsLoading, error, setError } = useRepoAnalysis();
  const { logged_in, repos, loading: authLoading } = useAuth();
  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState("");
  async function handleAnalyze(repoUrl: string) {
    if (!repoUrl.trim() || isLoading) return;
    setError(null); setProgress(""); setIsLoading(true);
    try { const data = await analyzeRepo(repoUrl.trim(), setProgress); setResult(data); navigate("/repository"); }
    catch (e) { setError(e instanceof Error ? e.message : "Analysis failed. Try again."); }
    finally { setIsLoading(false); }
  }
  return <div className="space-y-8 pb-10">
    <SectionHeader title="Analyze a public repository" description="Paste a GitHub repository URL to map its architecture and inspect the evidence." />
    <section aria-label="Start analysis" className="rounded-xl border bg-card p-5 sm:p-6 space-y-4">
      <form onSubmit={e => {e.preventDefault(); void handleAnalyze(url);}} className="space-y-3">
        <label htmlFor="repository-url" className="block text-sm font-medium">Public GitHub URL</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1"><Github aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input id="repository-url" type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://github.com/owner/repository" className="h-10 pl-9 font-mono text-sm" disabled={isLoading} />
          </div>
          <Button type="submit" disabled={isLoading || !url.trim()} className="h-10">{isLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Analyzing</> : <>Analyze repository <ArrowRight className="ml-2 h-4 w-4" /></>}</Button>
        </div>
      </form>
      {isLoading && <p role="status" className="text-sm text-muted-foreground">{progress || "Starting analysis?"}</p>}
      {error && <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
      {!logged_in && !authLoading && <p className="text-sm text-muted-foreground">Sign-in is optional for public repositories. <Button variant="link" className="h-auto p-0 text-sm" onClick={() => navigate("/login")}>Connect GitHub to list your public repositories</Button></p>}
    </section>
    {result && <section aria-label="Active analysis" className="rounded-xl border bg-card p-5 space-y-3"><h2 className="text-lg font-semibold">Continue your analysis</h2><p className="break-all font-mono text-sm">{result.repo_url}</p><p className="text-sm text-muted-foreground">Commit {result.commit.slice(0, 12)} ? {result.total_files} files ? {result.total_dependencies} dependencies</p><Button variant="outline" onClick={() => navigate("/repository")}>Open architecture graph <ArrowRight className="ml-2 h-4 w-4" /></Button></section>}
    {logged_in && !authLoading && <section className="space-y-3" aria-label="Connected repositories"><div className="flex items-baseline justify-between"><h2 className="text-lg font-semibold">Your public repositories</h2><span className="text-sm text-muted-foreground">{repos.length} available</span></div>
      {!repos.length ? <div className="rounded-xl border p-6 text-sm text-muted-foreground">Your connected GitHub account has no public repositories to list. You can still analyze a public URL above.</div>
        : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{repos.map(repo => <Card key={repo.full_name} className="min-w-0"><CardContent className="p-4 space-y-3"><div className="flex items-start gap-2"><FolderTree aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><h3 className="truncate font-medium" title={repo.full_name}>{repo.full_name}</h3><p className="text-sm text-muted-foreground line-clamp-2">{repo.description || "No description provided."}</p></div></div><div className="flex items-center justify-between gap-2"><span className="truncate text-xs text-muted-foreground">{repo.language || "Language unknown"}</span><Button size="sm" variant="outline" disabled={isLoading} onClick={() => void handleAnalyze(repo.html_url)}>Analyze <ArrowRight className="ml-1 h-3 w-3" /></Button></div></CardContent></Card>)}</div>}
    </section>}
  </div>;
}
