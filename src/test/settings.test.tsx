import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPreferences } from "@/lib/api";
import Settings from "@/pages/Settings";
vi.mock("@/context/RepoAnalysisContext", () => ({useRepoAnalysis: () => ({result:null})}));
describe("analysis preferences", () => {
  beforeEach(() => localStorage.clear());
  it("saves retrieval mode and valid rules", async () => {
    render(<Settings />);
    fireEvent.change(screen.getByLabelText("Answer retrieval"), {target:{value:"keyword"}});
    fireEvent.click(screen.getByRole("button", {name:"Add rule"}));
    fireEvent.change(screen.getByLabelText("Rule 1 name"), {target:{value:"Boundary"}});
    fireEvent.change(screen.getByLabelText("Rule 1 source"), {target:{value:"ui/*"}});
    fireEvent.change(screen.getByLabelText("Rule 1 target"), {target:{value:"db/*"}});
    fireEvent.click(screen.getByRole("button", {name:"Save preferences"}));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved in this browser"));
    expect(getPreferences()).toEqual({retrieval_mode:"keyword",rules:[{name:"Boundary",source:"ui/*",target:"db/*"}]});
    expect(screen.getByRole("button", {name:"Save and check active repository"})).toBeDisabled();
  });
  it("ignores corrupted stored rule objects", () => {
    localStorage.setItem("navigator-preferences", JSON.stringify({retrieval_mode:"graph", rules:[null]}));
    expect(getPreferences()).toEqual({retrieval_mode:"graph", rules:[]});
  });
  it("rejects invalid rule shapes and keeps existing settings intact", async () => {
    render(<Settings />);
    fireEvent.click(screen.getByRole("button", {name:"Advanced JSON"}));
    fireEvent.change(screen.getByLabelText("Architecture rules"), {target:{value:'[{"name":"bad"}]'}});
    fireEvent.click(screen.getByRole("button",{name:"Save preferences"}));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("source and target"));
    expect(localStorage.getItem("navigator-preferences")).toBeNull();
  });
  it("keeps invalid builder rules out of saved preferences", async () => {
    render(<Settings />);
    fireEvent.click(screen.getByRole("button", {name:"Add rule"}));
    fireEvent.click(screen.getByRole("button", {name:"Save preferences"}));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("source and target"));
    expect(localStorage.getItem("navigator-preferences")).toBeNull();
  });
});
