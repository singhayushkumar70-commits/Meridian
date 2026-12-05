import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types/erp';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  returnToAdmin: () => Promise<void>;
  impersonateUser: (userId: number) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const initAdminSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/auto-admin', {
        method: 'POST',
      });
      setAuthToken(res.token);
      setUser(res.user);
    } catch (err) {
      setAuthToken(null);
      setUser(null);
      setError(err instanceof Error ? err.message : 'Unable to initialize ERP admin session');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    initAdminSession();
  }, [initAdminSession]);

  const impersonateUser = async (userId: number) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>(`/api/auth/impersonate/${userId}`, {
      method: 'POST',
    });
    setAuthToken(res.token);
    setUser(res.user);
  };

  const returnToAdmin = async () => {
    await initAdminSession();
  };

  return (
    <AuthContext.Provider value={{ user, loading, error, returnToAdmin, impersonateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
