import { useMemo } from "react";
import { ReactFlow, Background, Controls, MarkerType, type Node, type Edge } from "@xyflow/react";
import dagre from "dagre";
import "@xyflow/react/dist/style.css";

export function ImpactGraph({ changed, paths }: { changed: string[]; paths: string[][] }) {
  const { nodes, edges, total } = useMemo(() => {
    const all = [...new Set([...changed, ...paths.flat()])];
    const visible = new Set(all.slice(0, 80));
    const graph = new dagre.graphlib.Graph(); graph.setGraph({rankdir: "LR", nodesep: 30, ranksep: 90}); graph.setDefaultEdgeLabel(() => ({}));
    visible.forEach(id => graph.setNode(id, {width: 220, height: 60}));
    const links = new Map<string, Edge>();
    paths.forEach(path => path.slice(0, -1).forEach((source, i) => {
      const target = path[i + 1], id = JSON.stringify([source, target]);
      if (visible.has(source) && visible.has(target)) { links.set(id, {id, source, target, markerEnd:{type:MarkerType.ArrowClosed}, label:"imports"}); graph.setEdge(source, target); }
    }));
    dagre.layout(graph);
    const nodes: Node[] = [...visible].map(id => ({id, position:{x:graph.node(id).x, y:graph.node(id).y}, data:{label:id},
      style:{width:220, background:changed.includes(id) ? "#7f1d1d" : "#713f12", color:"white", border:"1px solid #a1a1aa", fontSize:11}}));
    return {nodes, edges:[...links.values()], total:all.length};
  }, [changed, paths]);
  if (!nodes.length) return null;
  return <div className="space-y-1"><p className="text-xs text-muted-foreground">Red: selected/changed · amber: potentially affected · arrows: imports{total > 80 ? ` · showing 80 of ${total} files; full paths below` : ""}</p>
    <div className="h-80 rounded border"><ReactFlow key={nodes.map(n => n.id).join("|")} nodes={nodes} edges={edges} fitView nodesDraggable={false} nodesConnectable={false}><Background /><Controls showInteractive={false} /></ReactFlow></div>
  </div>;
}
