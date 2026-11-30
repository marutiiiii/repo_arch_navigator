import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ChangeAnalyzer from "@/pages/ChangeAnalyzer";
import { getChanges } from "@/lib/api";

vi.mock("@/context/RepoAnalysisContext", () => ({useRepoAnalysis: () => ({result:null})}));
vi.mock("@/lib/api", () => ({getChanges:vi.fn(), getScanHistory:vi.fn()}));
vi.mock("@/components/repo/ImpactGraph", () => ({ImpactGraph: () => null}));

describe("Change Analyzer modes", () => {
  it("keeps manual comparison available without a repository", () => {
    render(<ChangeAnalyzer />);
    expect(screen.getByText("Analyze a repository before comparing commits.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Compare code"}));
    expect(screen.getByLabelText("Previous code")).toBeInTheDocument();
    expect(screen.getByLabelText("Current code")).toBeInTheDocument();
    expect(getChanges).not.toHaveBeenCalled();
  });
});
