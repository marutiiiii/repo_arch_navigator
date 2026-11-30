import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { SectionHeader } from "@/components/SectionHeader";
import { Card, CardContent } from "@/components/ui/card";
import { FileTree } from "@/components/repo/FileTree";
import { GraphViewer } from "@/components/repo/GraphViewer";
import { FileDetailsCard } from "@/components/repo/FileDetailsCard";
import { Button } from "@/components/ui/button";
import { Download, RefreshCw, ArrowLeft, Network, Activity } from "lucide-react";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SystemArchitectureViewer } from "@/components/repo/SystemArchitectureViewer";
import { EvidencePanel } from "@/components/repo/EvidencePanel";
import { analyzeRepo } from "@/lib/api";

export type SelectionItem = { type: "file" | "folder"; path: string };

const RepositoryAnalysis = () => {
  const { result, setResult } = useRepoAnalysis();
  const [selectedItem, setSelectedItem] = useState<SelectionItem | undefined>();
  const [treeOpen, setTreeOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<"graph" | "files" | "inspector">("graph");
  function selectItem(item: SelectionItem) { setSelectedItem(item); setMobilePanel("inspector"); }
  const navigate = useNavigate();
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  async function rescan() {
    if (!result || scanning) return;
    setScanning(true); setScanError("");
    try { setResult(await analyzeRepo(result.repo_url)); setSelectedItem(undefined); }
    catch (e) { setScanError(e instanceof Error ? e.message : "Scan failed"); }
    finally { setScanning(false); }
  }

  function handleReset() {
    setResult(null);
    navigate("/");
  }

  return (
    <div className="space-y-5 pb-10">
      <SectionHeader
        title="Architecture Navigator"
        description={
          result
            ? `${result.repo_url} — ${result.total_files} files, ${result.total_dependencies} dependencies`
            : "Explore repository modules, visualize dependencies, and inspect components."
        }
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleReset} className="h-8 text-sm">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              New Repo
            </Button>
            <Button variant="outline" size="sm" onClick={rescan} disabled={!result || scanning} className="h-8 text-sm">
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              {scanning ? "Scanning…" : "Re-scan"}
            </Button>
            {result && (
              <Button
                size="sm"
                className="h-8 px-3 text-sm font-medium"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(result, null, 2)], {
                    type: "application/json",
                  });
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = "analysis.json";
                  a.click();
                  URL.revokeObjectURL(a.href);
                }}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Export JSON
              </Button>
            )}
          </div>
        }
      />
      {scanError && <p role="alert">{scanError}</p>}

      <div className="flex flex-wrap gap-2 lg:hidden" role="group" aria-label="Analysis panels">
        {(["graph", "files", "inspector"] as const).map(panel => <Button key={panel} size="sm" variant={mobilePanel === panel ? "default" : "outline"} onClick={() => setMobilePanel(panel)} aria-pressed={mobilePanel === panel}>{panel === "graph" ? "Graph" : panel === "files" ? "Files" : "Inspector"}</Button>)}
      </div>
      <div className="hidden gap-2 lg:flex" role="group" aria-label="Canvas panels">
        <Button size="sm" variant="outline" onClick={() => setTreeOpen(v => !v)} aria-pressed={treeOpen}>{treeOpen ? "Hide file tree" : "Show file tree"}</Button>
        <Button size="sm" variant="outline" onClick={() => setInspectorOpen(v => !v)} aria-pressed={inspectorOpen}>{inspectorOpen ? "Hide inspector" : "Show inspector"}</Button>
        <span className="ml-auto text-sm text-muted-foreground">Select a node to inspect its dependencies.</span>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left — File Tree */}
        <Card className={`${mobilePanel === "files" ? "block" : "hidden"} lg:col-span-2 ${treeOpen ? "lg:block" : "lg:hidden"} min-w-0 border-border bg-card`}>
          <CardContent className="p-3.5">
            <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-semibold text-foreground">Files</h3>
              <span className="text-xs font-mono text-muted-foreground border border-border px-1.5 py-0.5 rounded bg-muted/40">
                {result ? `${result.total_files} items` : "tree"}
              </span>
            </div>
            <div className="max-h-[640px] overflow-y-auto pr-1">
              <FileTree
                onFileSelect={(path) => selectItem({ type: "file", path })}
                selectedFile={selectedItem?.type === "file" ? selectedItem.path : undefined}
              />
            </div>
          </CardContent>
        </Card>

        {/* Center — Graph Viewers */}
        <Card className={`${mobilePanel === "graph" ? "block" : "hidden"} lg:block min-w-0 border-border bg-card ${treeOpen && inspectorOpen ? "lg:col-span-8" : treeOpen || inspectorOpen ? "lg:col-span-10" : "lg:col-span-12"}`}>
          <CardContent className="p-3.5">
            <Tabs defaultValue="dependency">
              <div className="mb-3 flex items-center justify-between">
                <TabsList className="h-7 p-0.5 bg-muted/60 border border-border rounded">
                  <TabsTrigger value="dependency" className="text-sm px-2.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground">
                    <Network className="w-3 h-3 mr-1.5 text-muted-foreground" /> Dependencies
                  </TabsTrigger>
                  <TabsTrigger value="architecture" className="text-sm px-2.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground">
                    <Activity className="w-3 h-3 mr-1.5 text-muted-foreground" /> Inferred Roles
                  </TabsTrigger>
                </TabsList>
                <span className="hidden text-xs font-mono text-muted-foreground sm:inline">
                  {result ? `${result.graph.nodes.length} nodes · ${result.graph.edges.length} edges` : ""}
                </span>
              </div>
              <p className="mb-3 text-xs text-muted-foreground">Node borders indicate an entry point or low, medium, or high incoming import count. Select a node to inspect it.</p>

              <TabsContent value="dependency" className="m-0">
                <GraphViewer onNodeSelect={(path, isFile) => selectItem(isFile ? { type: "file", path } : { type: "folder", path })} />
              </TabsContent>

              <TabsContent value="architecture" className="m-0">
                <SystemArchitectureViewer onNodeSelect={(path, isFile) => selectItem(isFile ? { type: "file", path } : { type: "folder", path })} />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        {/* Right — File Details */}
        <Card className={`${mobilePanel === "inspector" ? "block" : "hidden"} lg:col-span-2 ${inspectorOpen ? "lg:block" : "lg:hidden"} min-w-0 border-border bg-card`}>
          <CardContent className="p-3.5">
            <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-semibold text-foreground">Inspector</h3>
              <span className="text-xs font-mono text-muted-foreground border border-border px-1.5 py-0.5 rounded bg-muted/40">
                {selectedItem ? selectedItem.type : "idle"}
              </span>
            </div>
            <FileDetailsCard
              selectedItem={selectedItem}
              onFileSelect={(path) => selectItem({ type: "file", path })}
            />
          </CardContent>
        </Card>
      </div>
      <details className="rounded-lg border bg-card p-4"><summary className="cursor-pointer font-medium">Analysis evidence</summary><div className="mt-4"><EvidencePanel selectedFile={selectedItem?.type === "file" ? selectedItem.path : undefined} /></div></details>
    </div>
  );
};

export default RepositoryAnalysis;
