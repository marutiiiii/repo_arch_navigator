import type { Node, Edge } from "@xyflow/react";
import type { FolderData } from "./graphTypes";
import { useState, useEffect, useCallback } from "react";
import { Network, FolderTree, ArrowLeft, Search, FileCode, Layers, Info, ChevronRight } from "lucide-react";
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

// Clean semantic colors (GitHub / Vercel style)
const SEMANTIC_BORDER: Record<string, string> = {
  HIGH: "border-l-indigo-500",
  MEDIUM: "border-l-amber-500",
  LOW: "border-l-zinc-600",
};

const ROLE_BADGE: Record<string, string> = {
  Frontend: "bg-sky-500/10 text-sky-400 border-sky-500/20",
  Backend: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Database: "bg-pink-500/10 text-pink-400 border-pink-500/20",
  "AI/ML": "bg-purple-500/10 text-purple-400 border-purple-500/20",
  Config: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20",
};

// --------------------------------------------------------
// 1. Engineering Canvas Subsystem Node
// --------------------------------------------------------
const FolderNode = ({ data }: NodeProps) => {
  const isEntry = data.is_entry as boolean;
  const isDead = data.is_dead as boolean;
  const childCount = data.child_count as number;
  const tag = (data.tag as string) || "LOW";
  const label = data.label as string;
  const onDrillDown = data.onDrillDown as ((folder: string) => void) | undefined;

  return (
    <div
      className={cn(
        "group relative rounded-md border border-border bg-card p-3 shadow-sm transition-all hover:border-zinc-500 cursor-pointer min-w-[210px] max-w-[280px] border-l-4",
        isEntry ? "border-l-emerald-500" : SEMANTIC_BORDER[tag] ?? "border-l-zinc-600",
        isDead && "opacity-60"
      )}
    >
      <Handle type="target" position={Position.Top} className="!w-2 !h-2 !bg-zinc-500 !border-2 !border-background -mt-1" />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FolderTree className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
          <span className="font-semibold text-foreground text-xs tracking-tight truncate font-mono">
            {label}
          </span>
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
          <span className="text-[10px] font-mono text-muted-foreground">
            Import centrality: {tag}
          </span>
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
};

// --------------------------------------------------------
// 2. Engineering Canvas File Node
// --------------------------------------------------------
const FileNode = ({ data }: NodeProps) => {
  const label = data.label as string;
  const tag = (data.tag as string) || "LOW";
  const role = (data.role as string) || "Backend";
  const isEntry = data.is_entry as boolean;
  const isDead = data.is_dead as boolean;
  const fileName = label.split("/").pop() || label;

  return (
    <div
      className={cn(
        "group relative rounded-md border border-border bg-card p-2.5 shadow-sm transition-all hover:border-zinc-500 cursor-pointer min-w-[170px] max-w-[230px]",
        isDead && "opacity-50"
      )}
    >
      <Handle type="target" position={Position.Top} className="!w-2 !h-2 !bg-zinc-500 !border-2 !border-background" />

      <div className="flex items-center gap-1.5 min-w-0">
        <FileCode className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
        <span className="font-semibold text-foreground text-xs truncate font-mono">{fileName}</span>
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

const nodeTypes = {
  folderNode: FolderNode,
  fileNode: FileNode,
};

// --------------------------------------------------------
// 3. Dagre Layout Helper
// --------------------------------------------------------
const getLayoutedElements = (nodes: Node[], edges: Edge[], direction = "TB") => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: direction, nodesep: 50, ranksep: 80 });

  nodes.forEach((node) => {
    const isFolder = node.type === "folderNode";
    dagreGraph.setNode(node.id, { width: isFolder ? 220 : 180, height: isFolder ? 85 : 75 });
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  return {
    nodes: nodes.map((node) => {
      const nodePos = dagreGraph.node(node.id);
      const isFolder = node.type === "folderNode";
      const w = isFolder ? 220 : 180;
      const h = isFolder ? 85 : 75;
      return {
        ...node,
        position: {
          x: (nodePos?.x ?? 0) - w / 2,
          y: (nodePos?.y ?? 0) - h / 2,
        },
      };
    }),
    edges,
  };
};

// --------------------------------------------------------
// 4. Main Component with Engineering Canvas Styling
// --------------------------------------------------------
interface GraphViewerProps {
  onNodeSelect?: (path: string, isFile?: boolean) => void;
}

const GraphCanvas = ({ onNodeSelect }: GraphViewerProps) => {
  const { result } = useRepoAnalysis();

  const [drilldownFolder, setDrilldownFolder] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  const getFolder = useCallback((label: string) => {
    const parts = label.replace(/\\/g, "/").split("/");
    if (parts.length <= 1) return "/ (Root Files)";
    if (parts[0] === "src" && parts.length > 2) {
      return `${parts[0]}/${parts[1]}`;
    }
    return parts[0];
  }, []);

  useEffect(() => {
    if (!result?.graph) return;

    const activeNodes = result.graph.nodes;

    // ─────────────────────────────────────────────────────────
    // MODE A: MICRO DRILL-DOWN (Files inside a specific folder)
    // ─────────────────────────────────────────────────────────
    if (drilldownFolder) {
      const folderFiles = activeNodes.filter((n) => getFolder(n.label) === drilldownFolder);
      const filteredFiles = searchQuery.trim()
        ? folderFiles.filter((n) => n.label.toLowerCase().includes(searchQuery.toLowerCase()))
        : folderFiles;

      const fileIdSet = new Set(filteredFiles.map((n) => n.id));

      const rfNodes = filteredFiles.map((n) => {
        const fileAnalysis = result.analysis?.find((a) => a.file === n.label);
        return {
          id: n.id,
          type: "fileNode",
          data: {
            label: n.label,
            tag: n.tag,
            role: fileAnalysis?.role ?? "Backend",
            is_entry: n.is_entry,
            is_dead: n.is_dead,
          },
          position: { x: 0, y: 0 },
        };
      });

      const rfEdges: Edge[] = [];
      let edgeCounter = 0;
      result.graph.edges.forEach((e) => {
        if (fileIdSet.has(e.source) && fileIdSet.has(e.target)) {
          rfEdges.push({
            id: `micro_e_${edgeCounter++}`,
            source: e.source,
            target: e.target,
            animated: false,
            style: { stroke: "#52525b", strokeWidth: 1.5 },
            markerEnd: { type: MarkerType.ArrowClosed, color: "#71717a", width: 14, height: 14 },
          });
        }
      });

      const layouted = getLayoutedElements(rfNodes, rfEdges);
      setNodes(layouted.nodes);
      setEdges(layouted.edges);
      return;
    }

    // ─────────────────────────────────────────────────────────
    // MODE B: MACRO CLUSTERS (High-level Subsystem Architecture)
    // ─────────────────────────────────────────────────────────
    const folderMap = new Map<string, FolderData>();

    activeNodes.forEach((n) => {
      const folder = getFolder(n.label);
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
      const f = folderMap.get(folder)!;
      f.child_count += 1;
      f.children.push(n.id);
      if (n.is_entry) f.is_entry = true;
      if (!n.is_dead) f.is_dead = false;

      const tagRank: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
      if (tagRank[n.tag] > tagRank[f.tag as string]) {
        f.tag = n.tag;
      }
    });

    const nodeToFolder = new Map<string, string>();
    folderMap.forEach((fData) => {
      fData.children.forEach((nId: string) => nodeToFolder.set(nId, fData.id));
    });

    const folderEdges = new Map<string, Edge>();
    let edgeCounter = 0;

    result.graph.edges.forEach((e) => {
      const srcFolder = nodeToFolder.get(e.source);
      const tgtFolder = nodeToFolder.get(e.target);

      if (srcFolder && tgtFolder && srcFolder !== tgtFolder) {
        const key = `${srcFolder}==>${tgtFolder}`;
        if (!folderEdges.has(key)) {
          folderEdges.set(key, {
            id: `macro_e_${edgeCounter++}`,
            source: srcFolder,
            target: tgtFolder,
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

    const rfNodes = groupNodes.map((n) => ({
      id: n.id,
      type: "folderNode",
      data: { ...n },
      position: { x: 0, y: 0 },
    }));

    const rfEdges = Array.from(folderEdges.values());
    const layouted = getLayoutedElements(rfNodes, rfEdges);
    setNodes(layouted.nodes);
    setEdges(layouted.edges);
  }, [result, drilldownFolder, searchQuery, getFolder, onNodeSelect, setNodes, setEdges]);

  if (!result) {
    return (
      <div className="relative flex h-full min-h-[500px] items-center justify-center rounded-lg border border-border bg-card p-6">
        <EmptyState
          icon={Network}
          title="Dependency graph empty"
          description="Analyze a repository to explore modules and dependency flows."
          className="max-w-md border-none bg-transparent"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[560px] w-full rounded-lg border border-border bg-card overflow-hidden">
      {/* Top Filter & Breadcrumb Toolbar */}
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
              <Layers className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Subsystem Architecture</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Quick Search */}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={drilldownFolder ? "Filter files..." : "Filter modules..."}
              className="pl-7 pr-2.5 py-0.5 h-7 rounded border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-zinc-500 w-36 sm:w-48 font-mono"
            />
          </div>

          <span className="text-[10px] font-mono text-muted-foreground border border-border px-1.5 py-0.5 rounded bg-background">
            {nodes.length} nodes
          </span>
        </div>
      </div>

      {/* Engineering Canvas */}
      <div className="w-full bg-background relative flex-1" style={{ height: "560px" }}>
        {nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs font-mono text-muted-foreground z-10">
            No matching nodes.
          </div>
        )}

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) => {
            if (node.type === "folderNode") {
              onNodeSelect?.(node.data.label as string, false);
            } else if (node.type === "fileNode") {
              onNodeSelect?.(node.data.label as string, true);
            }
          }}
          onNodeDoubleClick={(_, node) => {
            if (node.type === "folderNode") {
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
              if (n.data?.tag === "HIGH") return "#6366f1";
              return "#3f3f46";
            }}
            maskColor="rgba(0,0,0,0.4)"
          />
        </ReactFlow>

        {/* Minimalist Engineering Legend */}
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-3 rounded border border-border bg-card/95 px-2.5 py-1 text-[10px] font-mono text-muted-foreground shadow-sm">
          <span className="flex items-center gap-1.5 text-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Entry Point
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" /> High Impact
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-600" /> Standard
          </span>
        </div>
      </div>
    </div>
  );
};

export const GraphViewer = (props: GraphViewerProps) => (
  <ReactFlowProvider>
    <GraphCanvas {...props} />
  </ReactFlowProvider>
);
