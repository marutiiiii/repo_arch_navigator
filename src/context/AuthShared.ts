import { createContext, useContext, useState, useEffect, ReactNode } from "react";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

export interface Repo {
  name: string;
  full_name: string;
  html_url: string;
  description: string;
  updated_at: string;
  language: string;
}

export interface UserProfile {
  name: string;
  username: string;
  avatar_url: string;
}

export interface AuthState {
  logged_in: boolean;
  provider: "github" | "google" | null;
  profile: UserProfile | null;
  repos: Repo[];
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  checkAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
