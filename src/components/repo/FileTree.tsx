import { ChevronRight, FileCode, Folder, FolderOpen } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import type { FileTreeNode } from "@/lib/api";

interface TreeItemProps {
  node: FileTreeNode;
  depth?: number;
  parentPath?: string;
  onSelect?: (name: string) => void;
  selectedFile?: string;
}

const TreeItem = ({ node, depth = 0, parentPath = "", onSelect, selectedFile }: TreeItemProps) => {
  const [open, setOpen] = useState(depth < 1);
  const path = parentPath ? `${parentPath}/${node.name}` : node.name;
  const isFolder = node.type === "folder";
  const isSelected = !isFolder && path === selectedFile;

  return (
    <div>
      <button
        onClick={() => {
          if (isFolder) setOpen(!open);
          else onSelect?.(path);
        }}
        className={cn(
          "group flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm transition-smooth",
          "hover:bg-muted text-muted-foreground hover:text-foreground",
          isSelected && "bg-primary/10 text-primary font-semibold"
        )}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        {isFolder ? (
          <>
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
            {open ? (
              <FolderOpen className="h-4 w-4 text-primary" />
            ) : (
              <Folder className="h-4 w-4 text-primary" />
            )}
          </>
        ) : (
          <>
            <span className="w-3.5" />
            <FileCode className="h-4 w-4 text-muted-foreground" />
          </>
        )}
        <span className="truncate font-medium">{node.name}</span>
      </button>
      {isFolder && open && node.children && node.children.length > 0 && (
        <div>
          {node.children.map((child) => (
            <TreeItem
              key={child.name}
              node={child}
              depth={depth + 1}
              parentPath={path}
              onSelect={onSelect}
              selectedFile={selectedFile}
            />
          ))}
        </div>
      )}
    </div>
  );
};

interface FileTreeProps {
  onFileSelect?: (name: string) => void;
  selectedFile?: string;
}

export const FileTree = ({ onFileSelect, selectedFile }: FileTreeProps) => {
  const { result } = useRepoAnalysis();
  const tree = result?.file_tree ?? [];

  return (
    <div className="space-y-0.5">
      {!result && <p className="text-sm text-muted-foreground">Analyze a repository to see its files.</p>}
      {tree.map((node) => (
        <TreeItem
          key={node.name}
          node={node}
          onSelect={onFileSelect}
          selectedFile={selectedFile}
        />
      ))}
    </div>
  );
};
