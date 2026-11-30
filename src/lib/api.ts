// Base URL of the Flask backend â€“ set VITE_API_URL in .env / Vercel env vars
const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

export interface Citation { id: string; path: string; start_line: number; end_line: number; commit: string; url: string }
export interface ArchitectureRule { name: string; source: string; target: string }
export interface Relationship { source: string; target: string | null; specifier: string; line: number; status: string; reason: string }
export interface Violation extends Relationship { rule: string }
export interface ImpactPath { file: string; path: string[]; depth: number; is_test: boolean; evidence_snapshot?: string }
export interface Preferences { retrieval_mode: "graph" | "keyword"; rules: ArchitectureRule[] }
export function validRules(rules: unknown): rules is ArchitectureRule[] {
  return Array.isArray(rules) && rules.length <= 30 && rules.every(r => r && [r.name, r.source, r.target].every(v => typeof v === "string" && v.trim().length > 0 && v.length <= 200));
}
export function getPreferences(): Preferences {
  try { const saved = JSON.parse(localStorage.getItem("navigator-preferences") || "null"); if (saved && validRules(saved.rules) && ["graph", "keyword"].includes(saved.retrieval_mode)) return saved; } catch { /* use defaults */ }
  return { retrieval_mode: "graph", rules: [] };
}
let activeSnapshot: { repo_url: string; snapshot_id: string } | null = null;
export function setActiveSnapshot(result: AnalysisResult | null) { activeSnapshot = result; }
async function post<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const snapshot = activeSnapshot?.repo_url.replace(/\/$/, "") === String(body.repo_url).replace(/\/$/, "") ? activeSnapshot.snapshot_id : undefined;
  const response = await fetch(`${BASE_URL}${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ snapshot_id: snapshot, ...body }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export interface AskCodeResponse {
  answer: string;
  referenced_files: string[];
  citations: Citation[];
  status: string;
}

export interface FileAnalysis {
  file: string;
  score: number;
  tag: "HIGH" | "MEDIUM" | "LOW";
  role?: string;
  is_entry: boolean;
  is_dead: boolean;
}

export interface GraphNode {
  id: string;
  label: string;
  type: string;
  score: number;
  tag: string;
  is_entry: boolean;
  is_dead: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

export interface FileTreeNode {
  name: string;
  type: "folder" | "file";
  children?: FileTreeNode[];
}

export interface AnalysisResult {
  repo_url: string;
  snapshot_id: string;
  commit: string;
  entry_points: string[];
  relationships: Relationship[];
  unresolved_imports: Relationship[];
  warnings: { file: string; line: number; message: string }[];
  circular_dependencies: string[][];
  architecture_violations: Violation[];
  limitations: string[];
  entry_point: string | null;
  total_files: number;
  total_dependencies: number;
  analysis: FileAnalysis[];
  file_tree: FileTreeNode[];
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  schema_version: number;
}

export interface CompatibilityReport {
  requirements: Record<string, string>;
  issues: string[];
  suggestions: string[];
  commands: string;
}

export interface DeadSnippet {
  file: string;
  name: string;
  kind: "function" | "class" | "export";
  lineno: number;
  end_lineno: number;
  lines: number;
  is_private: boolean;
  confidence: string;
  reason: string;
}

export interface DeadFile {
  file: string;
  lines: number;
  confidence: string;
  reason: string;
}

export interface DeadCodeReport {
  summary: {
    dead_files: number;
    dead_snippets: number;
    total_lines_recoverable: number;
  };
  dead_files: DeadFile[];
  dead_snippets: DeadSnippet[];
}

export interface ChangeAnalysis {
  architecture_timeline: {commit: string; files: number; dependencies: number; cycles: number; violations: number}[];
  recommended_tests: {file: string; reason: string; evidence: ImpactPath[]}[];
  base_commit: string | null;
  target_commit: string;
  changed_files: string[];
  impacts: { file: string; is_test: boolean; evidence: ImpactPath[] }[];
  new_cycles: string[][];
  limitations: string[];
  commit: {
    message: string;
    author: string;
    timestamp: string;
  };
  stats: {
    added: number;
    removed: number;
    modified: number;
  };
  diff_raw: string;
}

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/health`);
    const data = await res.json();
    return data.status === "ok";
  } catch {
    return false;
  }
}

export async function analyzeRepo(repoUrl: string, onProgress?: (message: string) => void): Promise<AnalysisResult> {
  const { job_id } = await post<{ job_id: string }>("/jobs", { repo_url: repoUrl, rules: getPreferences().rules });
  for (let attempt = 0; attempt < 180; attempt++) {
    const res = await fetch(`${BASE_URL}/jobs/${job_id}`);
    const job = await res.json();
    if (!res.ok || job.status === "failed") throw new Error(job.error || "Analysis failed");
    onProgress?.(job.message || "Analysis complete");
    if (job.status === "complete") { setActiveSnapshot(job.result); return job.result; }
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  throw new Error("Analysis timed out. Try again.");
}
export const getCompatibility = (repoUrl: string) => post<CompatibilityReport>("/compatibility", { repo_url: repoUrl });
export const getDeadCode = (repoUrl: string) => post<DeadCodeReport>("/dead-code", { repo_url: repoUrl });
export const getChanges = (repoUrl: string, base?: string, target?: string) => post<ChangeAnalysis>("/changes", { repo_url: repoUrl, rules: getPreferences().rules, base: base || undefined, target: target || undefined });
export const askCode = (repoUrl: string, question: string, history: {role: string; content: string}[] = []) => post<AskCodeResponse>("/ask", { repo_url: repoUrl, question, history, retrieval_mode: getPreferences().retrieval_mode });
export async function getFileContent(repoUrl: string, filePath: string): Promise<string> {
  return (await post<{ content: string }>("/file-content", { repo_url: repoUrl, file_path: filePath })).content;
}
export const getImpact = (repoUrl: string, file: string) => post<{ impacts: ImpactPath[] }>("/impact", { repo_url: repoUrl, file });
export const checkRules = (repoUrl: string, rules: ArchitectureRule[]) => post<{ violations: Violation[] }>("/architecture-rules", { repo_url: repoUrl, rules });

export interface ScanSummary { scanned_at: number; commit: string; snapshot_id: string; files: number; dependencies: number; cycles: number; violations: number; rules: ArchitectureRule[] }
export const getScanHistory = (repoUrl: string) => post<{scans: ScanSummary[]}>("/scan-history", {repo_url:repoUrl});

export interface OwnershipContributorShare { name: string; activity: number; share: number }
export interface OwnershipModule {
  module: string; contributors: OwnershipContributorShare[]; contributor_count: number;
  file_touches: number; commits: number; churn_lines: number; concentration: number;
  bus_factor: number; architectural_importance: number; hotspot_score: number;
  hotspot_factors: { activity: number; churn: number; importance: number; concentration: number };
}
export interface OwnershipReport {
  commit: string;
  coverage: { requested_since: string; requested_until: string; oldest_available_commit: string | null;
    oldest_inspected_commit: string | null; actual_since: string | null; complete: boolean; commit_limit_reached: boolean;
    commits_inspected: number; file_events: number };
  summary: { active_contributors: number; concentrated_modules: number; high_risk_hotspots: number; estimated_bus_factor: number };
  modules: OwnershipModule[]; hotspots: OwnershipModule[];
  contributors: { name: string; file_touches: number;
    modules: { module: string; file_touches: number; files: {file: string; touches: number}[] }[];
    recent_changes: {file: string; module: string; commit: string; date: string; lines_changed: number}[] }[];
  methodology: { activity: string; concentration: string; bus_factor: string; hotspot: string; limitations: string[] };
}
export const getOwnership = (repoUrl: string) => post<OwnershipReport>("/ownership", { repo_url: repoUrl });
