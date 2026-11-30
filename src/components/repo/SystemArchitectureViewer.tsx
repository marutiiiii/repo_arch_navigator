import type { Node, Edge } from "@xyflow/react";
import type { FolderData } from "./graphTypes";
import { useState, useEffect, useCallback, Component, ErrorInfo, ReactNode } from "react";
import { Network, FolderTree, Activity, Shield, FileCode, ArrowLeft, Search, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/states/EmptyState";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import dagre from "dagre";
import {
  ReactFlow,
  ReactFlowProvider,
  MiniMap,
  Controls,
  Background,
  BackgroundVariant,
  useNodesState,
  useEdgesState,
  Handle,
  Position,
  NodeProps,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { cn } from "@/lib/utils";

const ROLE_BADGE: Record<string, string> = {
  Frontend: "bg-sky-500/10 text-sky-400 border-sky-500/20",
  Backend: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Database: "bg-pink-500/10 text-pink-400 border-pink-500/20",
  "AI/ML": "bg-purple-500/10 text-purple-400 border-purple-500/20",
  Config: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20",
};

const SEMANTIC_BORDER: Record<string, string> = {
  HIGH: "border-l-indigo-500",
  MEDIUM: "border-l-amber-500",
  LOW: "border-l-zinc-600",
};

// --------------------------------------------------------
// 1. Engineering Canvas Subsystem Node
// --------------------------------------------------------
const ArchNode = ({ data }: NodeProps) => {
  const isFolder = data.is_folder as boolean;
  const isEntry = data.is_entry as boolean;
  const isDead = data.is_dead as boolean;
  const tag = (data.tag as string) || "LOW";
  const label = data.label as string;
  const role = (data.role as string) || "Backend";
  const childCount = data.child_count as number;
  const onDrillDown = data.onDrillDown as ((folder: string) => void) | undefined;

  if (isFolder) {
    return (
      <div
        className={cn(
          "group relative rounded-md border border-border bg-card p-3 shadow-sm transition-all hover:border-zinc-500 cursor-pointer min-w-[200px] max-w-[270px] border-l-4",
          isEntry ? "border-l-emerald-500" : SEMANTIC_BORDER[tag] ?? "border-l-zinc-600",
          isDead && "opacity-60"
        )}
      >
        <Handle type="target" position={Position.Top} className="!w-2 !h-2 !bg-zinc-500 !border-2 !border-background -mt-1" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FolderTree className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
            <span className="font-semibold text-foreground text-xs tracking-tight truncate font-mono">{label}</span>
          </div>
          <span className="text-[10px] text-muted-foreground font-mono bg-muted/60 px-1.5 py-0.2 rounded border border-border shrink-0">
            {childCount} {childCount === 1 ? "file" : "files"}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-border/50 text-[11px]">
          {isEntry ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Entry Module
            </span>
          ) : (
            <span className="text-[10px] font-mono text-muted-foreground">Import centrality: {tag}</span>
          )}
          {onDrillDown && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrillDown(label);
              }}
              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-foreground bg-muted/60 hover:bg-accent border border-border px-1.5 py-0.5 rounded transition-colors"
            >
              Explore <ChevronRight className="h-3 w-3" />
            </button>
          )}
        </div>
        <Handle type="source" position={Position.Bottom} className="!w-2 !h-2 !bg-zinc-500 !border-2 !border-background -mb-1" />
      </div>
    );
  }

  // Individual file node
  return (
    <div
      className={cn(
        "group relative rounded-md border border-border bg-card p-2.5 shadow-sm transition-all hover:border-zinc-500 cursor-pointer min-w-[160px] max-w-[220px]",
        isDead && "opacity-50"
      )}
    >
      <Handle type="target" position={Position.Top} className="!w-2 !h-2 !bg-zinc-500 !border-2 !border-background" />
      <div className="flex items-center gap-1.5 min-w-0">
        <FileCode className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
        <span className="font-semibold text-foreground text-xs truncate font-mono">{label.split("/").pop()}</span>
      </div>
      <div className="flex items-center justify-between gap-1 mt-1.5">
        <span className={cn("text-[9px] font-mono px-1.5 py-0.2 rounded border", ROLE_BADGE[role] ?? "bg-muted text-muted-foreground border-border")}>
          {role}
        </span>
        {isEntry && (
          <span className="text-[9px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1 rounded">
            ENTRY
          </span>
        )}
      </div>
      <p className="text-[10px] text-muted-foreground font-mono truncate mt-1 text-left" title={label}>
        {label}
      </p>
      <Handle type="source" position={Position.Bottom} className="!w-2 !h-2 !bg-zinc-500 !border-2 !border-background" />
    </div>
  );
};

const nodeTypes = { archNode: ArchNode };

// --------------------------------------------------------
// 2. Dagre layout helper
// --------------------------------------------------------
const getLayoutedElements = (nodes: Node[], edges: Edge[], isFlow: boolean, direction = "TB") => {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: isFlow ? 40 : 60, ranksep: isFlow ? 70 : 90 });

  nodes.forEach((n) => g.setNode(n.id, { width: n.data?.is_folder ? 210 : 170, height: n.data?.is_folder ? 85 : 75 }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);

  return {
    nodes: nodes.map((n) => {
      const pos = g.node(n.id);
      return { ...n, position: { x: (pos?.x ?? 0) - (n.data?.is_folder ? 105 : 85), y: (pos?.y ?? 0) - (n.data?.is_folder ? 42 : 37) } };
    }),
    edges,
  };
};

// --------------------------------------------------------
// 3. Error Boundary
// --------------------------------------------------------
class FlowErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message };
  }
  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ReactFlow Error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-500/10 p-4 text-red-500 z-50">
          <h3 className="font-bold text-sm font-mono">ReactFlow Error</h3>
          <p className="font-mono text-xs mt-1 text-muted-foreground">{this.state.error}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

// --------------------------------------------------------
// 4. Main Component with Modern Engineering Canvas
// --------------------------------------------------------
interface SystemArchitectureViewerProps {
  onNodeSelect?: (path: string, isFile?: boolean) => void;
}

const SystemArchitectureCanvas = ({ onNodeSelect }: SystemArchitectureViewerProps) => {
  const { result } = useRepoAnalysis();

  const [selectedRole, setSelectedRole] = useState<string>("All Roles");
  const [drilldownFolder, setDrilldownFolder] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  const getFolder = useCallback((label: string) => {
    const parts = label.replace(/\\/g, "/").split("/");
    if (parts.length <= 1) return "/ (Root Files)";
    if (parts[0] === "src" && parts.length > 2) return `${parts[0]}/${parts[1]}`;
    return parts[0];
  }, []);

  const getRole = useCallback((f: { file: string; role?: string }) => {
    if (f.role) return f.role;
    const lc = f.file.replace(/\\/g, "/").toLowerCase();
    if (lc.endsWith(".tsx") || lc.endsWith(".jsx") || lc.endsWith(".css") || lc.endsWith(".html") || lc.includes("src/pages") || lc.includes("src/components") || lc.includes("src/views")) return "Frontend";
    if (lc.endsWith(".json") || lc.endsWith(".yml") || lc.endsWith(".yaml") || lc.endsWith(".toml") || lc.endsWith(".md") || lc.endsWith(".txt")) return "Config";
    return "Backend";
  }, []);

  useEffect(() => {
    if (!result?.graph) return;

    let rfNodes: Node[];
    let rfEdges: Edge[] = [];

    // ── FLOW-BASED VIEW ──────────────────────────────────
    if (drilldownFolder) {
      const roleFiles = result.analysis.filter((f) => {
        const role = getRole(f);
        if (selectedRole !== "All Roles" && role !== selectedRole) return false;
        return getFolder(f.file) === drilldownFolder;
      });

      const filtered = searchQuery.trim()
        ? roleFiles.filter((f) => f.file.toLowerCase().includes(searchQuery.toLowerCase()))
        : roleFiles;

      const fileSet = new Set(filtered.map((f) => f.file));

      rfNodes = filtered.map((f, i) => ({
        id: `dr-file-${i}`,
        type: "archNode",
        data: {
          label: f.file,
          is_folder: false,
          role: getRole(f),
          tag: f.tag ?? "LOW",
          is_entry: f.is_entry ?? false,
          is_dead: f.is_dead ?? false,
        },
        position: { x: 0, y: 0 },
      }));

      let edgeCount = 0;
      const fileToId = new Map(filtered.map((f, i) => [f.file, `dr-file-${i}`]));
      result.graph.edges.forEach((e) => {
        const sNorm = e.source.replace(/\\/g, "/");
        const tNorm = e.target.replace(/\\/g, "/");
        const sMatch = fileSet.has(sNorm) ? sNorm : undefined;
        const tMatch = fileSet.has(tNorm) ? tNorm : undefined;
        if (sMatch && tMatch && sMatch !== tMatch) {
          const sId = fileToId.get(sMatch);
          const tId = fileToId.get(tMatch);
          if (sId && tId) {
            rfEdges.push({
              id: `dr_e_${edgeCount++}`,
              source: sId,
              target: tId,
              animated: false,
              style: { stroke: "#52525b", strokeWidth: 1.5 },
              markerEnd: { type: MarkerType.ArrowClosed, color: "#71717a", width: 14, height: 14 },
            });
          }
        }
      });
    }

    // ── ROLE-BASED VIEW: MACRO FOLDERS ───────────────────
    else {
      const shortToAbs = new Map<string, string>();
      result.graph.nodes.forEach((n) => {
        shortToAbs.set(n.label, n.id);
        shortToAbs.set(n.label.replace(/\\/g, "/"), n.id);
      });

      const filteredFiles = result.analysis.filter((f) => {
        const role = getRole(f);
        if (selectedRole !== "All Roles" && role !== selectedRole) return false;
        return true;
      });

      const activeAbsIds = new Set<string>();
      filteredFiles.forEach((f) => {
        const normalized = f.file.replace(/\\/g, "/");
        const abs = shortToAbs.get(f.file) || shortToAbs.get(normalized);
        if (abs) activeAbsIds.add(abs);
      });

      const folderMap = new Map<string, FolderData>();
      filteredFiles.forEach((f) => {
        const folder = getFolder(f.file);
        if (!folderMap.has(folder)) {
          folderMap.set(folder, {
            id: `dir-${folder}`,
            label: folder,
            is_folder: true,
            child_count: 0,
            is_entry: false,
            is_dead: true,
            tag: "LOW",
            children: [] as string[],
            onDrillDown: (targetFolder: string) => {
              setDrilldownFolder(targetFolder);
              onNodeSelect?.(targetFolder, false);
            },
          });
        }
        const fd = folderMap.get(folder)!;
        fd.child_count += 1;
        const normalized = f.file.replace(/\\/g, "/");
        const abs = shortToAbs.get(f.file) || shortToAbs.get(normalized);
        if (abs) fd.children.push(abs);
        if (f.is_entry) fd.is_entry = true;
        if (!f.is_dead) fd.is_dead = false;
        const rank: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
        if (rank[f.tag] > rank[fd.tag]) fd.tag = f.tag;
      });

      const nodeToFolder = new Map<string, string>();
      folderMap.forEach((fData) => {
        fData.children.forEach((absId: string) => nodeToFolder.set(absId, fData.id));
      });

      const fEdgeMap = new Map<string, Edge>();
      let ec = 0;
      result.graph.edges.forEach((e) => {
        const srcIn = activeAbsIds.has(e.source) || activeAbsIds.has(e.source.replace(/\\/g, "/"));
        const tgtIn = activeAbsIds.has(e.target) || activeAbsIds.has(e.target.replace(/\\/g, "/"));
        if (!srcIn || !tgtIn) return;

        const s = nodeToFolder.get(e.source) || nodeToFolder.get(e.source.replace(/\\/g, "/"));
        const t = nodeToFolder.get(e.target) || nodeToFolder.get(e.target.replace(/\\/g, "/"));
        if (s && t && s !== t) {
          const key = `${s}=>${t}`;
          if (!fEdgeMap.has(key)) {
            fEdgeMap.set(key, {
              id: `fe_${ec++}`,
              source: s,
              target: t,
              animated: false,
              style: { stroke: "#52525b", strokeWidth: 1.5 },
              markerEnd: { type: MarkerType.ArrowClosed, color: "#71717a", width: 14, height: 14 },
            });
          }
        }
      });

      let groupNodes = Array.from(folderMap.values());
      if (searchQuery.trim()) {
        groupNodes = groupNodes.filter((g) =>
          g.label.toLowerCase().includes(searchQuery.toLowerCase())
        );
      }

      rfNodes = groupNodes.map((n) => ({
        id: n.id,
        type: "archNode",
        data: { ...n },
        position: { x: 0, y: 0 },
      }));
      rfEdges = Array.from(fEdgeMap.values());
    }

    if (rfNodes.length > 0) {
      try {
        const layouted = getLayoutedElements(rfNodes, rfEdges, !!drilldownFolder);
        setNodes(layouted.nodes);
        setEdges(layouted.edges);
      } catch (err) {
        console.error("Dagre layout error:", err);
        setNodes([]);
        setEdges([]);
      }
    } else {
      setNodes([]);
      setEdges([]);
    }
  }, [result, selectedRole, drilldownFolder, searchQuery, getFolder, getRole, onNodeSelect, setNodes, setEdges]);

  if (!result) {
    return (
      <div className="relative flex h-full min-h-[500px] items-center justify-center rounded-lg border border-border bg-card p-6">
        <EmptyState
          icon={Network}
          title="System Architecture empty"
          description="Analyze a repository to view subsystems and inferred roles."
          className="max-w-md border-none bg-transparent"
        />
      </div>
    );
  }

  const roleOptions = ["All Roles", ...new Set(result.analysis.map(f => f.role || "Unclassified"))];

  return (
    <div className="flex flex-col h-full min-h-[560px] w-full rounded-lg border border-border bg-card overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between border-b border-border bg-muted/30 px-3.5 py-2 gap-3 z-20">
        <div className="flex items-center gap-2">
          {drilldownFolder ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrilldownFolder(null)}
                className="flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-card hover:bg-muted text-foreground text-xs font-medium transition-colors"
              >
                <ArrowLeft className="h-3 w-3 text-muted-foreground" />
                <span>Overview</span>
              </button>
              <span className="text-muted-foreground text-xs">/</span>
              <span className="flex items-center gap-1 text-xs font-mono font-semibold text-foreground px-1.5 py-0.5 rounded bg-muted">
                {drilldownFolder}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground tracking-tight">
              <Activity className="h-3.5 w-3.5 text-muted-foreground" />
              <span>System Roles & Architecture</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Role selector */}
          <div className="flex items-center gap-1">
            <Shield className="h-3 w-3 text-muted-foreground" />
            <select
              value={selectedRole}
              onChange={(e) => {
                setSelectedRole(e.target.value);
                setDrilldownFolder(null);
              }}
              className="px-2 py-0.5 h-7 bg-background border border-border rounded text-xs font-medium text-foreground outline-none focus:border-zinc-500"
            >
              {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          {/* Quick Search */}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search..."
              className="pl-7 pr-2 py-0.5 h-7 rounded border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-zinc-500 w-28 sm:w-36 font-mono"
            />
          </div>
        </div>
      </div>

      {/* Canvas */}
      <div className="w-full bg-background relative flex-1" style={{ height: "560px" }}>
        {nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs font-mono text-muted-foreground z-10">
            No matching nodes.
          </div>
        )}

        <FlowErrorBoundary>
          <ReactFlow
            key={nodes.length > 0 ? "loaded" : "empty"}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_, node) => {
              if (node.data?.is_folder) {
                onNodeSelect?.(node.data.label as string, false);
              } else if (node.data?.label) {
                onNodeSelect?.(node.data.label as string, true);
              }
            }}
            onNodeDoubleClick={(_, node) => {
              if (node.data?.is_folder) {
                setDrilldownFolder(node.data.label as string);
                onNodeSelect?.(node.data.label as string, false);
              }
            }}
            fitView
            minZoom={0.15}
            maxZoom={1.5}
            onlyRenderVisibleElements={true}
            attributionPosition="bottom-right"
          >
            <Background color="#27272a" variant={BackgroundVariant.Dots} gap={24} size={1} />
            <Controls className="bg-card border-border shadow-sm text-foreground rounded" />
            <MiniMap
              className="bg-card border-border shadow-sm rounded overflow-hidden !bottom-3 !right-3"
              nodeColor={(n) => {
                if (n.data?.is_entry) return "#22c55e";
                return "#3f3f46";
              }}
              maskColor="rgba(0,0,0,0.4)"
            />
          </ReactFlow>
        </FlowErrorBoundary>

        {/* Minimalist Legend */}
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2.5 rounded border border-border bg-card/95 px-2.5 py-1 text-[10px] font-mono text-muted-foreground shadow-sm">
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> Frontend</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Backend</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-pink-400" /> Database</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-purple-400" /> AI/ML</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-zinc-400" /> Config</span>
        </div>
      </div>
    </div>
  );
};

export const SystemArchitectureViewer = (props: SystemArchitectureViewerProps) => (
  <ReactFlowProvider>
    <SystemArchitectureCanvas {...props} />
  </ReactFlowProvider>
);
