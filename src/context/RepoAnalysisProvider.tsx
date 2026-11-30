import { createContext, useContext, useState, ReactNode } from "react";
import { RepoAnalysisContext } from "./RepoAnalysisShared";
import { setActiveSnapshot } from "@/lib/api";
import type { AnalysisResult } from "@/lib/api";
import type { ChatMessage } from "./RepoAnalysisShared";
export function RepoAnalysisProvider({ children }: { children: ReactNode }) {
  const [result, updateResult] = useState<AnalysisResult | null>(() => {
    try { const saved = JSON.parse(sessionStorage.getItem("navigator-analysis") || "null"); if (saved?.snapshot_id && saved.schema_version === 2) { setActiveSnapshot(saved); return saved; } } catch { /* start clean */ }
    return null;
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const setResult = (next: AnalysisResult | null) => {
    updateResult(next); setActiveSnapshot(next); setChatHistory([]);
    try { if (next) sessionStorage.setItem("navigator-analysis", JSON.stringify(next)); else sessionStorage.removeItem("navigator-analysis"); } catch { /* large snapshots remain in memory */ }
  };

  return (
    <RepoAnalysisContext.Provider
      value={{ result, setResult, isLoading, setIsLoading, error, setError, chatHistory, setChatHistory }}
    >
      {children}
    </RepoAnalysisContext.Provider>
  );
}
