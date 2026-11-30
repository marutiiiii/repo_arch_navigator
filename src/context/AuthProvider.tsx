import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { AuthContext } from "./AuthShared";
import type { AuthState } from "./AuthShared";
const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
export function AuthProvider({ children }: { children: ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({
    logged_in: false,
    provider: null,
    profile: null,
    repos: [],
    loading: true,
  });

  const checkAuth = async () => {
    try {
      const res = await fetch(`${BASE_URL}/auth/me`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setAuthState({
          logged_in: data.logged_in,
          provider: data.provider,
          profile: data.profile,
          repos: data.repos || [],
          loading: false,
        });
      } else {
        setAuthState(prev => ({ ...prev, loading: false }));
      }
    } catch {
      setAuthState(prev => ({ ...prev, loading: false }));
    }
  };

  const logout = async () => {
    try {
      const response = await fetch(`${BASE_URL}/auth/logout`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error("Logout failed");
      sessionStorage.removeItem("navigator-analysis");
      setAuthState({
        logged_in: false,
        provider: null,
        profile: null,
        repos: [],
        loading: false,
      });
      window.location.href = "/login";
    } catch {}
  };

  useEffect(() => {
    checkAuth();
  }, []);

  return (
    <AuthContext.Provider value={{ ...authState, checkAuth, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
