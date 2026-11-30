import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OwnershipMap from "@/pages/OwnershipMap";
import { getOwnership, type OwnershipReport } from "@/lib/api";
import { useRepoAnalysis } from "@/context/RepoAnalysisContext";

vi.mock("@/lib/api", () => ({ getOwnership: vi.fn() }));
vi.mock("@/context/RepoAnalysisContext", () => ({ useRepoAnalysis: vi.fn() }));

const report: OwnershipReport = {
  commit: "a".repeat(40),
  coverage: { requested_since: "2026-08-08T00:00:00Z", requested_until: "2026-11-06T00:00:00Z",
    oldest_available_commit: null, oldest_inspected_commit: "2026-10-01T00:00:00Z", actual_since: "2026-10-01T00:00:00Z",
    complete: false, commit_limit_reached: true, commits_inspected: 2, file_events: 3 },
  summary: { active_contributors: 2, concentrated_modules: 1, high_risk_hotspots: 0, estimated_bus_factor: 1 },
  modules: [
    { module: "api", contributors: [{name:"Alice",activity:2,share:1}], contributor_count:1, file_touches:2, commits:2,
      churn_lines:10, concentration:1, bus_factor:1, architectural_importance:2, hotspot_score:60,
      hotspot_factors:{activity:1,churn:1,importance:1,concentration:1} },
    { module: "web", contributors: [{name:"Bob",activity:1,share:1}], contributor_count:1, file_touches:1, commits:1,
      churn_lines:1, concentration:1, bus_factor:1, architectural_importance:0, hotspot_score:20,
      hotspot_factors:{activity:0.5,churn:0.2,importance:0,concentration:1} },
  ],
  hotspots: [],
  contributors: [{name:"Alice",file_touches:2, modules:[{module:"api",file_touches:2,files:[{file:"api/main.py",touches:2}]}],
    recent_changes:[{file:"api/main.py",module:"api",commit:"b".repeat(40),date:"2026-11-01T00:00:00Z",lines_changed:4}]}],
  methodology: {activity:"File touches",concentration:"Leading share",bus_factor:"50% of touches",hotspot:"Weighted factors",limitations:["Names may collide"]},
};

describe("Ownership Map", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(useRepoAnalysis).mockReturnValue({result:{repo_url:"https://github.com/a/b",snapshot_id:"id"}} as ReturnType<typeof useRepoAnalysis>);
  });
  it("shows loading and partial coverage", async () => {
    let resolve!: (value: OwnershipReport) => void;
    vi.mocked(getOwnership).mockReturnValue(new Promise(r => {resolve=r;}));
    render(<OwnershipMap />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading ownership");
    resolve(report);
    await waitFor(() => expect(screen.getByRole("note")).toHaveTextContent("Partial coverage"));
    expect(screen.getByText(/Oldest inspected commit/)).toBeInTheDocument();
  });
  it("shows an error and supports retry", async () => {
    vi.mocked(getOwnership).mockRejectedValueOnce(new Error("Service unavailable")).mockResolvedValueOnce(report);
    render(<OwnershipMap />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable"));
    fireEvent.click(screen.getByRole("button", {name:"Retry"}));
    await waitFor(() => expect(screen.getByText("Module ownership")).toBeInTheDocument());
  });
  it("shows the empty activity state", async () => {
    vi.mocked(getOwnership).mockResolvedValue({...report, modules:[], contributors:[], hotspots:[]});
    render(<OwnershipMap />);
    await waitFor(() => expect(screen.getByText(/No indexed file changes/)).toBeInTheDocument());
  });
  it("filters modules and shows contributor files", async () => {
    vi.mocked(getOwnership).mockResolvedValue(report);
    render(<OwnershipMap />);
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Search modules"), {target:{value:"api"}});
    expect(screen.getByRole("table")).toHaveTextContent("api");
    expect(screen.getByRole("table")).not.toHaveTextContent("web");
    fireEvent.change(screen.getByLabelText("Filter contributor"), {target:{value:"Alice"}});
    expect(screen.getByText("api/main.py (2)")).toBeInTheDocument();
  });
});
