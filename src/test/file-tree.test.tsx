import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileTree } from "@/components/repo/FileTree";
const state = vi.hoisted(() => ({ result: null as null | { file_tree: unknown[] } }));
vi.mock("@/context/RepoAnalysisContext", () => ({ useRepoAnalysis: () => state }));
afterEach(cleanup);
describe("real repository tree", () => {
  it("shows an empty state without fabricated files", () => {
    state.result = null; render(<FileTree />);
    expect(screen.getByText("Analyze a repository to see its files.")).toBeInTheDocument();
    expect(screen.queryByText("package.json")).toBeNull();
  });
  it("selects a nested file by its full repository-relative path", () => {
    state.result = { file_tree:[{name:"src",type:"folder",children:[{name:"app.ts",type:"file"}]}] };
    const onSelect=vi.fn(); render(<FileTree onFileSelect={onSelect} />);
    fireEvent.click(screen.getByText("app.ts")); expect(onSelect).toHaveBeenCalledWith("src/app.ts");
  });
});
