import { LogOut, GitBranch } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";

export const Topbar = () => {
  const { profile, logged_in, logout } = useAuth();
  const { result } = useRepoAnalysis();

  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur sm:px-5">
      <SidebarTrigger className="text-muted-foreground hover:text-foreground h-7 w-7" />

      {/* Active Repo Context / Breadcrumb */}
      <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        <span className={`truncate ${result?.repo_url ? "max-w-36 font-medium text-foreground sm:max-w-64" : "font-semibold text-foreground"}`} title={result?.repo_url || "Codemire"}>
          {result?.repo_url ? result.repo_url.split("/").slice(-2).join("/") : "CODEMIRE"}
        </span>
        <span className="hidden text-muted-foreground/40 sm:inline">/</span>
        <span className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
          <GitBranch className="h-3 w-3" /> {result?.commit?.slice(0, 10) || "No snapshot"}
        </span>
      </div>

      {/* Actions & User Profile */}
      <div className="flex items-center gap-2 ml-auto md:ml-0">
        <div className="flex items-center gap-2 pl-2 border-l border-border">
          {profile?.avatar_url ? (
            <img src={profile.avatar_url} alt="Avatar" className="h-6 w-6 rounded-full border border-border" />
          ) : (
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 border border-zinc-700 text-[10px] font-bold text-zinc-100">
              {profile?.name?.charAt(0) || "U"}
            </div>
          )}
          <span className="hidden lg:inline text-xs font-medium text-foreground max-w-[100px] truncate">
            {profile?.name || "Guest"}
          </span>
        </div>

        {logged_in && <Button
          variant="ghost"
          size="sm"
          onClick={logout}
          className="h-7 px-2 text-muted-foreground hover:text-destructive text-xs"
          title="Sign out"
        >
          <LogOut className="h-3.5 w-3.5 mr-1" />
          <span className="hidden sm:inline">Logout</span>
        </Button>}
      </div>
    </header>
  );
};
