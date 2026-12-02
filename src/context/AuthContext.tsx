import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types/erp';

interface AuthContextValue {
  user: AuthUser | null;
  needsAdminClaim: boolean;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  claimAdmin: (params: { username: string; fullName: string; email: string; password: string }) => Promise<void>;
  impersonateUser: (userId: number) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [needsAdminClaim, setNeedsAdminClaim] = useState(false);
  const [loading, setLoading] = useState(true);

  const checkStatus = useCallback(async () => {
    setLoading(true);
    try {
      const status = await apiFetch<{ needsAdminClaim: boolean }>('/api/auth/status');
      setNeedsAdminClaim(status.needsAdminClaim);
    } catch {
      // ignore initial status fetch error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  const login = async (username: string, password: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setAuthToken(res.token);
    setUser(res.user);
    setNeedsAdminClaim(false);
  };

  const claimAdmin = async (params: { username: string; fullName: string; email: string; password: string }) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    setAuthToken(res.token);
    setUser(res.user);
    setNeedsAdminClaim(false);
  };

  const impersonateUser = async (userId: number) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>(`/api/auth/impersonate/${userId}`, {
      method: 'POST',
    });
    setAuthToken(res.token);
    setUser(res.user);
  };

  const logout = () => {
    setAuthToken(null);
    setUser(null);
    checkStatus();
  };

  return (
    <AuthContext.Provider value={{ user, needsAdminClaim, loading, login, claimAdmin, impersonateUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
