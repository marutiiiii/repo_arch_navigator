import { useRef, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bot, User, Send, Loader2, FileCode,
  ChevronDown, ChevronUp, Trash2, ArrowLeft, Terminal
} from "lucide-react";
import { SectionHeader } from "@/components/SectionHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/states/EmptyState";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";
import { askCode } from "@/lib/api";
import type { ChatMessage } from "@/context/RepoAnalysisContext";
import { cn } from "@/lib/utils";

function buildSuggestions(
  entryPoint: string | null,
  totalFiles: number,
  highFiles: { file: string }[]
): string[] {
  const chips: string[] = [
    "How is this project structured overall?",
    "What does the entry point do?",
    "Which are the most critical files and why?",
    "Are there any circular dependencies?",
    "How are frontend and backend decoupled?",
  ];

  if (entryPoint) {
    chips[1] = `What does ${entryPoint} do and what does it handle?`;
  }
  if (highFiles.length > 0) {
    chips[2] = `Explain the role of ${highFiles[0].file.split("/").pop()}`;
  }
  return chips;
}

function MessageContent({ content }: { content: string }) {
  const parts = content.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {parts.map((part, i) => {
        if (part.startsWith("```")) {
          const lines = part.split("\n");
          const lang = lines[0].replace("```", "").trim();
          const code = lines.slice(1, -1).join("\n");
          return (
            <pre
              key={i}
              className="overflow-x-auto rounded border border-border bg-muted/40 p-3 font-mono text-xs text-foreground"
            >
              {lang && (
                <span className="mb-1 block text-[10px] uppercase font-mono text-muted-foreground border-b border-border/50 pb-1">
                  {lang}
                </span>
              )}
              {code}
            </pre>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap text-sm text-foreground/90 leading-relaxed">
            {part}
          </p>
        );
      })}
    </div>
  );
}

function ReferencedFiles({ files }: { files: string[] }) {
  const [open, setOpen] = useState(false);
  if (!files || files.length === 0) return null;
  return (
    <div className="mt-2 rounded border border-border bg-muted/30">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(!open)}
      >
        <span className="flex items-center gap-1.5">
          <FileCode className="h-3 w-3" />
          {files.length} file{files.length !== 1 ? "s" : ""} referenced
        </span>
        {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>
      {open && (
        <div className="border-t border-border px-3 py-1.5 space-y-1">
          {files.map((f) => (
            <div key={f} className="break-all font-mono text-xs text-foreground">
              {f}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const AskCode = () => {
  const { result, chatHistory, setChatHistory } = useRepoAnalysis();
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const navigate = useNavigate();
  const activeSnapshot = useRef(result?.snapshot_id);
  activeSnapshot.current = result?.snapshot_id;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chatHistory, loading]);

  const highFiles = result?.analysis.filter((f) => f.tag === "HIGH") ?? [];
  const suggestions = buildSuggestions(
    result?.entry_point ?? null,
    result?.total_files ?? 0,
    highFiles
  );

  async function sendMessage(textToSend?: string) {
    const text = (textToSend ?? input).trim();
    if (!text || !result || loading) return;
    const requestSnapshot = result.snapshot_id;

    setInput("");
    const userMsg: ChatMessage = {
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };
    setChatHistory((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const historyPayload = chatHistory.slice(-8).map((m) => ({
        role: m.role === "user" ? ("user" as const) : ("ai" as const),
        content: m.content,
      }));

      const res = await askCode(result.repo_url, text, historyPayload);
      if (activeSnapshot.current !== requestSnapshot) return;
      const aiMsg: ChatMessage = {
        role: "ai",
        content: res.answer,
        timestamp: new Date().toISOString(),
        referenced_files: res.referenced_files,
        citations: res.citations,
      };
      setChatHistory((prev) => [...prev, aiMsg]);
    } catch (e: unknown) {
      const errMsg: ChatMessage = {
        role: "ai",
        content: `Error: ${e instanceof Error ? e.message : "Failed to get a response."}`,
        timestamp: new Date().toISOString(),
      };
      setChatHistory((prev) => [...prev, errMsg]);
    } finally {
      setLoading(false);
      textareaRef.current?.focus();
    }
  }

  if (!result) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[500px]">
        <Card className="border-border bg-card max-w-md w-full p-6 text-center">
          <EmptyState
            icon={Terminal}
            title="No repository analyzed yet"
            description="Analyze a repository on the Dashboard first to interact with the architecture copilot."
          />
          <div className="mt-4 flex justify-center">
            <Button onClick={() => navigate("/")} className="h-8 px-3 text-xs font-mono bg-foreground text-background hover:bg-foreground/90">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Go to Dashboard
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col space-y-4 h-[calc(100vh-7rem)]">
      <SectionHeader
        title="Architecture Copilot"
        description={`Context: ${result.repo_url.split("/").slice(-2).join("/")} (${result.total_files} files indexed)`}
        actions={
          chatHistory.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setChatHistory([])}
              className="h-7 text-xs font-mono"
            >
              <Trash2 className="mr-1.5 h-3 w-3" />
              Clear
            </Button>
          )
        }
      />

      {/* Chat terminal */}
      <Card className="flex flex-col flex-1 overflow-hidden border-border bg-card min-h-0">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
          {chatHistory.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full gap-5 py-8 text-center max-w-lg mx-auto">
              <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-muted">
                <Terminal className="h-5 w-5 text-foreground" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground font-mono">Codebase Architecture Assistant</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Answers questions using the AST graph, file trees, and real source context.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5 justify-center">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => sendMessage(s)}
                    className="rounded border border-border bg-muted/40 hover:bg-muted px-2.5 py-1 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {chatHistory.map((msg, i) => (
            <div
              key={i}
              className={cn("flex gap-2.5", msg.role === "user" ? "flex-row-reverse" : "flex-row")}
            >
              <div
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs font-mono mt-0.5",
                  msg.role === "ai"
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground border border-border"
                )}
              >
                {msg.role === "ai" ? <Terminal className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
              </div>

              <div className={cn("max-w-[80%]", msg.role === "user" ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "rounded-md px-3.5 py-2.5 border text-xs",
                    msg.role === "user"
                      ? "bg-muted text-foreground border-border"
                      : "bg-card text-foreground border-border"
                  )}
                >
                  {msg.role === "ai" ? (
                    <MessageContent content={msg.content} />
                  ) : (
                    <p className="text-xs leading-relaxed font-mono">{msg.content}</p>
                  )}
                </div>
                {msg.role === "ai" && msg.referenced_files && (
                  <ReferencedFiles files={msg.referenced_files} />
                )}
                {msg.citations && msg.citations.length > 0 && <div className="mt-2 space-y-1 text-xs">
                  <p className="text-muted-foreground">Retrieved source evidence · verify claims against these lines</p>
                  {msg.citations.map(c => <a key={c.id} className="block underline" href={c.url} target="_blank" rel="noreferrer">[{c.id}] {c.path}:{c.start_line}–{c.end_line} · {c.commit.slice(0, 8)}</a>)}
                </div>}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex gap-2.5">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-foreground text-background text-xs">
                <Terminal className="h-3.5 w-3.5" />
              </div>
              <div className="rounded-md border border-border bg-card px-3.5 py-2 text-xs font-mono text-muted-foreground flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground" />
                Analyzing repository AST and thinking...
              </div>
            </div>
          )}
        </div>

        {/* Input bar */}
        <div className="border-t border-border bg-card p-3">
          <div className="flex gap-2 items-end">
            <Textarea
              ref={textareaRef}
              id="ask-code-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Ask questions about this repository... (Enter to send, Shift+Enter for newline)"
              className="min-h-[44px] max-h-[120px] resize-none bg-muted/40 border-border font-mono text-xs focus-visible:ring-1 focus-visible:ring-zinc-500"
              rows={1}
              disabled={loading}
            />
            <Button
              id="ask-send-btn"
              size="sm"
              className="h-10 px-3 bg-foreground text-background hover:bg-foreground/90 shrink-0 font-mono text-xs"
              onClick={() => sendMessage()}
              disabled={loading || !input.trim()}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};

export default AskCode;
