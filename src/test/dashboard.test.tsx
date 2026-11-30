import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "@/pages/Dashboard";
import { useAuth } from "@/context/AuthContext";

vi.mock("react-router-dom", () => ({useNavigate: () => vi.fn()}));
vi.mock("@/context/RepoAnalysisContext", () => ({useRepoAnalysis: () => ({result:null, setResult:vi.fn(), isLoading:false, setIsLoading:vi.fn(), error:null, setError:vi.fn()})}));
vi.mock("@/context/AuthContext", () => ({useAuth:vi.fn()}));

describe("dashboard entry states", () => {
  beforeEach(() => vi.resetAllMocks());
  it("shows public URL analysis while signed out without an account empty state", () => {
    vi.mocked(useAuth).mockReturnValue({logged_in:false, repos:[], loading:false} as ReturnType<typeof useAuth>);
    render(<Dashboard />);
    expect(screen.getByLabelText("Public GitHub URL")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:/Analyze repository/})).toBeDisabled();
    expect(screen.getByText(/Sign-in is optional/)).toBeInTheDocument();
    expect(screen.queryByText(/connected GitHub account has no public repositories/)).not.toBeInTheDocument();
  });
  it("shows the connected empty state only for a signed-in user", () => {
    vi.mocked(useAuth).mockReturnValue({logged_in:true, repos:[], loading:false} as ReturnType<typeof useAuth>);
    render(<Dashboard />);
    expect(screen.getByText(/connected GitHub account has no public repositories/)).toBeInTheDocument();
  });
});
