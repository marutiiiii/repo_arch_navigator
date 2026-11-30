import { createContext, useContext, useState, ReactNode } from "react";
import { setActiveSnapshot, Citation } from "@/lib/api";
import type { AnalysisResult } from "@/lib/api";

export interface ChatMessage {
  role: "user" | "ai";
  content: string;
  referenced_files?: string[];
  timestamp: string;
  citations?: Citation[];
}

interface RepoAnalysisContextValue {
  result: AnalysisResult | null;
  setResult: (r: AnalysisResult | null) => void;
  isLoading: boolean;
  setIsLoading: (v: boolean) => void;
  error: string | null;
  setError: (e: string | null) => void;
  chatHistory: ChatMessage[];
  setChatHistory: (h: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => void;
}

export const RepoAnalysisContext = createContext<RepoAnalysisContextValue | null>(null);

export function useRepoAnalysis() {
  const ctx = useContext(RepoAnalysisContext);
  if (!ctx) throw new Error("useRepoAnalysis must be used inside RepoAnalysisProvider");
  return ctx;
}
