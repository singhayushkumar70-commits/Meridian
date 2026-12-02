import React, { useState } from 'react';
import { ShieldCheck, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FeedbackBanner } from './StatusTag';

export function AuthGate() {
  const { needsAdminClaim, login, claimAdmin } = useAuth();
  const [username, setUsername] = useState('admin');
  const [fullName, setFullName] = useState('ERP System Administrator');
  const [email, setEmail] = useState('admin@meridian-erp.local');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (needsAdminClaim) {
        await claimAdmin({ username, fullName, email, password });
      } else {
        await login(username, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f6f7] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#38BDF8]" />
            <h1 className="text-base font-semibold tracking-tight">Meridian S/4 Enterprise ERP</h1>
          </div>
          <p className="mt-1 text-xs text-slate-300">
            Procure-to-Pay · Materials Management · Financial Accounting
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {needsAdminClaim ? 'Initial System Administrator Setup' : 'Enterprise Logon'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {needsAdminClaim
                ? 'Create the initial ADMIN account to unlock the ERP workspace and manage role-based users (SU01).'
                : 'Sign in with your ERP user credentials. Role-based permissions apply to all transactions.'}
            </p>
          </div>

          <FeedbackBanner message={error} type="error" onDismiss={() => setError(null)} />

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">User ID</label>
            <input
              type="text"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20 focus:border-[#0070F2] font-mono"
            />
          </div>

          {needsAdminClaim && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20 focus:border-[#0070F2]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20 focus:border-[#0070F2]"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {needsAdminClaim ? 'Set Administrator Password (min 6 chars)' : 'Password'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20 focus:border-[#0070F2]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0070F2] hover:bg-[#005CC8] rounded transition-colors disabled:opacity-50"
          >
            <Lock className="w-4 h-4" />
            {submitting
              ? 'Authenticating...'
              : needsAdminClaim
              ? 'Claim Admin & Launch ERP'
              : 'Log On to Meridian S/4'}
          </button>
        </form>
      </div>
    </div>
  );
}
