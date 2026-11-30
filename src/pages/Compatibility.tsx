import { useEffect, useState } from "react";
import { SectionHeader } from "@/components/SectionHeader";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/states/EmptyState";
import { AlertCircle, Cpu, FileMinus, Lightbulb, Terminal, Loader2 } from "lucide-react";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { getCompatibility, CompatibilityReport } from "@/lib/api";

const REQUIREMENTS_KEYS = ["Operating System", "Package Manager", "Required Services", "Language"];

const Compatibility = () => {
  const { result } = useRepoAnalysis();
  const [report, setReport] = useState<CompatibilityReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!result?.repo_url) return;
    let mounted = true;
    const fetchCompat = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getCompatibility(result.repo_url);
        if (mounted) setReport(data);
      } catch (e: unknown) {
        if (mounted) setError(e instanceof Error ? e.message : "Failed to load compatibility report.");
      } finally {
        if (mounted) setLoading(false);
      }
    };
    fetchCompat();
    return () => {
      mounted = false;
    };
  }, [result?.repo_url, result?.snapshot_id]);

  const unusedFiles = result?.analysis.filter((f) => f.is_dead) || [];

  return (
    <div className="space-y-6 pb-12">
      <SectionHeader
        title="Runtime Requirements"
        description="Inspect declared runtimes, package managers, and inferred services."
      />

      {loading && (
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground p-4 border border-border bg-card rounded-md">
          <Loader2 className="h-4 w-4 animate-spin text-foreground" />
          Auditing manifests and runtime compatibility...
        </div>
      )}

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs font-mono text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {!result && !loading && !error && (
        <EmptyState
          icon={Cpu}
          title="No Repository Selected"
          description="Analyze a repository on the Dashboard first to view runtime requirements."
        />
      )}

      {result && report && (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* 1. Required environments */}
            <Card className="lg:col-span-2 border-border bg-card">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center gap-2 border-b border-border pb-2">
                  <Cpu className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <h3 className="text-xs font-semibold text-foreground font-mono">Environment Manifest Requirements</h3>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono">
                  {REQUIREMENTS_KEYS.map((r) => (
                    <div key={r} className="rounded border border-border bg-muted/20 p-2.5 flex flex-col justify-between">
                      <p className="text-[10px] uppercase text-muted-foreground">{r}</p>
                      <p className="mt-1 text-xs font-bold text-foreground break-words">
                        {report.requirements[r] || "Unknown"}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* 2. Compatibility score */}
            <Card className="border-border bg-card">
              <CardContent className="flex flex-col items-center justify-center p-4">
                <h3 className="self-start text-xs font-semibold text-foreground font-mono uppercase tracking-wider mb-2">
                  Inspection Scope
                </h3>
                <div className="mt-2">
                  <p className="text-sm text-muted-foreground">Manifest inspection only. Runtime compatibility and installation have not been verified.</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 3. Issues */}
            <Card className="border-border bg-card">
              <CardContent className="p-4">
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                    <h3 className="text-xs font-semibold text-foreground font-mono">Detected Issues</h3>
                  </div>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-border bg-muted text-muted-foreground">
                    {report.issues.length} detected
                  </span>
                </div>
                {report.issues.length === 0 ? (
                  <EmptyState
                    icon={AlertCircle}
                    title="No manifest issues detected"
                    description="No conflicts or version incompatibilities found in manifests."
                    className="border-none bg-transparent shadow-none"
                  />
                ) : (
                  <ul className="space-y-1.5 text-xs font-mono text-muted-foreground">
                    {report.issues.map((iss, i) => (
                      <li key={i} className="flex items-start gap-2 p-1.5 rounded bg-rose-500/5 border border-rose-500/20 text-rose-300">
                        <span className="text-rose-400">•</span>
                        <span>{iss}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* 4. Suggestions */}
            <Card className="border-border bg-card">
              <CardContent className="p-4">
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-1.5">
                    <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
                    <h3 className="text-xs font-semibold text-foreground font-mono">Setup Suggestions</h3>
                  </div>
                </div>
                {report.suggestions.length === 0 ? (
                  <EmptyState
                    icon={Lightbulb}
                    title="No setup actions required"
                    description="No additional suggestions were inferred from the inspected manifests."
                    className="border-none bg-transparent shadow-none"
                  />
                ) : (
                  <ul className="space-y-1.5 text-xs font-mono text-muted-foreground">
                    {report.suggestions.map((sug, i) => (
                      <li key={i} className="flex items-start gap-2 p-1.5 rounded bg-muted/30 border border-border text-foreground/90">
                        <span className="text-amber-400">→</span>
                        <span>{sug}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 5. Command box */}
          <Card className="border-border bg-card">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center gap-1.5 border-b border-border pb-2">
                <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
                <h3 className="text-xs font-semibold text-foreground font-mono">Initialization Commands</h3>
              </div>
              <pre className="overflow-x-auto rounded border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground">
{report.commands || `# Setup commands will appear here once compatibility analysis is complete\n$ —`}
              </pre>
            </CardContent>
          </Card>

          {/* 6. Unused files */}
          <Card className="border-border bg-card">
            <CardContent className="p-4">
              <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
                <div className="flex items-center gap-1.5">
                  <FileMinus className="h-3.5 w-3.5 text-muted-foreground" />
                  <h3 className="text-xs font-semibold text-foreground font-mono">Potentially Unused Files</h3>
                </div>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-border bg-muted text-muted-foreground">
                  {unusedFiles.length} files
                </span>
              </div>

              {unusedFiles.length === 0 ? (
                <EmptyState
                  icon={FileMinus}
                  title="No unused-file candidates found"
                  description="No candidates were identified under the recognized entry points and supported import rules."
                  className="border-none bg-transparent shadow-none"
                />
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1 font-mono">
                  {unusedFiles.map((f) => (
                    <div key={f.file} className="text-xs text-muted-foreground p-1.5 rounded border border-border/40 bg-muted/20 hover:text-foreground">
                      {f.file}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

export default Compatibility;
