import {
  FileCode, Tag, Zap, Skull, ArrowRightLeft, BookOpen, FolderTree, ChevronRight
} from "lucide-react";
import { EmptyState } from "@/components/states/EmptyState";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { SelectionItem } from "@/pages/RepositoryAnalysis";

interface Props {
  selectedItem?: SelectionItem;
  onFileSelect?: (path: string) => void;
}

export const FileDetailsCard = ({ selectedItem, onFileSelect }: Props) => {
  const { result } = useRepoAnalysis();

  if (!result || !selectedItem) {
    return (
      <EmptyState
        icon={FileCode}
        title="Select an element"
        description="Click a file or folder node in the engineering canvas to inspect its architecture."
      />
    );
  }

  const tagBadge: Record<string, string> = {
    HIGH: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20",
    MEDIUM: "bg-amber-500/10 text-amber-400 border-amber-500/20",
    LOW: "bg-muted text-muted-foreground border-border",
  };

  // ----------------------------------------------------------------------
  // FOLDER VIEW
  // ----------------------------------------------------------------------
  if (selectedItem.type === "folder") {
    const folderPath = selectedItem.path;
    const isRoot = folderPath === "/ (Root Files)";

    const childFiles = result.analysis.filter((f) => {
      const normalizedPath = f.file.replace(/\\/g, "/");
      if (isRoot) return normalizedPath.indexOf("/") === -1;
      return normalizedPath.startsWith(folderPath + "/") || normalizedPath === folderPath;
    });

    const rank: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    childFiles.sort((a, b) => rank[b.tag] - rank[a.tag]);

    return (
      <div className="space-y-3 flex flex-col h-full max-h-[600px]">
        {/* Header */}
        <div className="flex items-start gap-2 border-b border-border pb-2.5">
          <FolderTree className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="flex flex-col min-w-0">
            <p className="break-all text-xs font-mono font-bold text-foreground leading-relaxed">
              {folderPath}
            </p>
            <p className="text-[10px] font-mono text-muted-foreground mt-0.5">
              {childFiles.length} {childFiles.length === 1 ? "file" : "files"} in subsystem
            </p>
          </div>
        </div>

        {/* Scrollable List */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 pb-4">
          {childFiles.map((f) => {
            const fileName = f.file.split(/[/\\]/).pop() || f.file;
            return (
              <div
                key={f.file}
                onClick={() => onFileSelect?.(f.file)}
                className="group flex items-center justify-between p-2 rounded border border-border bg-card hover:border-zinc-500 cursor-pointer transition-colors"
              >
                <div className="flex flex-col gap-0.5 overflow-hidden">
                  <div className="flex items-center gap-1.5">
                    <FileCode className="h-3 w-3 text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
                    <span className="text-xs font-mono text-foreground truncate max-w-[150px]">
                      {fileName}
                    </span>
                  </div>
                  <div className="flex gap-1 mt-0.5">
                    <span className={`text-[9px] font-mono px-1 rounded border ${tagBadge[f.tag]}`}>
                      {f.tag}
                    </span>
                    {f.is_entry && (
                      <span className="text-[9px] font-mono px-1 rounded border bg-emerald-500/10 text-emerald-400 border-emerald-500/20">
                        ENTRY
                      </span>
                    )}
                  </div>
                </div>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 group-hover:text-foreground transition-colors shrink-0" />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ----------------------------------------------------------------------
  // FILE VIEW
  // ----------------------------------------------------------------------
  const selectedFile = selectedItem.path;
  const fileData = result.analysis.find((f) => f.file === selectedFile);
  const dependents = result.graph.edges.filter(e => e.target === selectedFile).length;
  const imports = result.graph.edges.filter(e => e.source === selectedFile).length;

  return (
    <div className="space-y-3.5">
      {/* File name */}
      <div className="flex items-start gap-2 border-b border-border pb-2.5">
        <FileCode className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="break-all text-xs font-mono font-bold text-foreground">
            {selectedFile.split("/").pop()}
          </p>
          <p className="text-[10px] font-mono text-muted-foreground truncate" title={selectedFile}>
            {selectedFile}
          </p>
        </div>
      </div>

      {/* Badges */}
      {fileData && (
        <div className="flex flex-wrap gap-1.5 font-mono">
          <span className={`text-[10px] px-1.5 py-0.5 rounded border ${tagBadge[fileData.tag]}`}>
            Import centrality: {fileData.tag}
          </span>
          {fileData.is_entry && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border bg-emerald-500/10 text-emerald-400 border-emerald-500/20">
              Entry Point
            </span>
          )}
          {fileData.is_dead && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border bg-rose-500/10 text-rose-400 border-rose-500/20">
              Potentially unused
            </span>
          )}
        </div>
      )}

      {/* Stats grid */}
      {fileData && (
        <div className="grid grid-cols-2 gap-2 font-mono">
          <div className="rounded border border-border bg-muted/30 p-2 text-center">
            <p className="text-base font-bold text-foreground">{fileData.score}</p>
            <p className="text-[10px] text-muted-foreground uppercase">Incoming imports</p>
          </div>
          <div className="rounded border border-border bg-muted/30 p-2 text-center">
            <p className="text-base font-bold text-foreground">{imports} / {dependents}</p>
            <p className="text-[10px] text-muted-foreground uppercase">Out / In</p>
          </div>
        </div>
      )}


    </div>
  );
};
