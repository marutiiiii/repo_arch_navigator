import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeRepo, getChanges, getPreferences, setActiveSnapshot, type AnalysisResult } from "@/lib/api";

describe("snapshot API contracts", () => {
  beforeEach(() => { localStorage.clear(); setActiveSnapshot(null); });
  afterEach(() => vi.unstubAllGlobals());
  it("pins follow-up comparisons to the analyzed snapshot", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ok: true, json: async () => ({})});
    vi.stubGlobal("fetch", fetchMock);
    setActiveSnapshot({repo_url:"https://github.com/a/b",snapshot_id:"snapshot-one"} as AnalysisResult);
    await getChanges("https://github.com/a/b", "abc123", "def456");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({repo_url:"https://github.com/a/b",snapshot_id:"snapshot-one",base:"abc123",target:"def456",rules:[]});
  });
  it("does not send another repository's snapshot", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ok:true,json:async()=>({})}); vi.stubGlobal("fetch",fetchMock);
    setActiveSnapshot({repo_url:"https://github.com/a/b",snapshot_id:"wrong"} as AnalysisResult);
    await getChanges("https://github.com/c/d");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).snapshot_id).toBeUndefined();
  });
  it("surfaces failed analysis jobs instead of showing partial results", async () => {
    vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({job_id:"job"})}).mockResolvedValueOnce({ok:true,json:async()=>({status:"failed",error:"Parser failed"})}));
    await expect(analyzeRepo("https://github.com/a/b")).rejects.toThrow("Parser failed");
  });
  it("recovers from malformed local preferences", () => {
    localStorage.setItem("navigator-preferences","broken json");
    expect(getPreferences().retrieval_mode).toBe("graph");
  });
});
