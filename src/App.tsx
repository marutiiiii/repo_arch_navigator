import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppLayout } from "./layouts/AppLayout";
const Dashboard = lazy(() => import("./pages/Dashboard.tsx"));
const RepositoryAnalysis = lazy(() => import("./pages/RepositoryAnalysis.tsx"));
const Compatibility = lazy(() => import("./pages/Compatibility.tsx"));
const ChangeAnalyzer = lazy(() => import("./pages/ChangeAnalyzer.tsx"));
const AskCode = lazy(() => import("./pages/AskCode.tsx"));
const Settings = lazy(() => import("./pages/Settings.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));
const Login = lazy(() => import("./pages/Login.tsx"));
const DeadCodeAnalyzer = lazy(() => import("./pages/DeadCodeAnalyzer.tsx"));
const OwnershipMap = lazy(() => import("./pages/OwnershipMap.tsx"));
import { RepoAnalysisProvider } from "./context/RepoAnalysisContext";
import { AuthProvider, useAuth } from "./context/AuthContext";


const App = () => (
    <AuthProvider>
      <RepoAnalysisProvider>
        <TooltipProvider>
          <BrowserRouter>
            <Suspense fallback={<p role="status" className="p-6">Loading view…</p>}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<AppLayout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/repository" element={<RepositoryAnalysis />} />
              <Route path="/compatibility" element={<Compatibility />} />
              <Route path="/changes" element={<ChangeAnalyzer />} />
              <Route path="/ask" element={<AskCode />} />
              <Route path="/dead-code" element={<DeadCodeAnalyzer />} />
              <Route path="/ownership" element={<OwnershipMap />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
            </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </RepoAnalysisProvider>
  </AuthProvider>
);

export default App;
