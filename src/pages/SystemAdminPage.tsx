import React, { useEffect, useState, useCallback } from 'react';
import { UserPlus, ArrowRightLeft } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { ErpRole } from '../types/erp';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

interface NumberRange {
  object_code: string;
  description: string;
  prefix: string;
  current_number: number;
  min_number: number;
  max_number: number;
}

interface SystemUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: ErpRole;
  is_active: number;
  created_at: string;
}

interface AuditLogRow {
  id: number;
  timestamp: string;
  username: string;
  tcode: string;
  action: string;
  entity_type: string;
  entity_id: string;
  document_number: string | null;
}

export function SystemAdminPage({
  subTab,
  onChangeSubTab,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
}) {
  const { user, impersonateUser } = useAuth();
  const [ranges, setRanges] = useState<NumberRange[]>([]);
  const [users, setUsers] = useState<SystemUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const [userModal, setUserModal] = useState(false);
  const [userForm, setUserForm] = useState({
    username: '',
    fullName: '',
    email: '',
    password: '',
    role: 'BUYER' as ErpRole,
  });

  const [editRange, setEditRange] = useState<NumberRange | null>(null);

  const load = useCallback(async () => {
    try {
      const [nr, logs] = await Promise.all([
        apiFetch<NumberRange[]>('/api/reports/number-ranges'),
        apiFetch<AuditLogRow[]>('/api/reports/audit-logs'),
      ]);
      setRanges(nr);
      setAuditLogs(logs);

      if (user?.role === 'ADMIN') {
        const usr = await apiFetch<SystemUser[]>('/api/auth/users');
        setUsers(usr);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load system settings' });
    }
  }, [user?.role]);

  useEffect(() => {
    load();
  }, [load]);

  const tab = ['snro', 'su01', 'aut10'].includes(subTab) ? subTab : 'snro';

  const auditCols: ColumnDef<AuditLogRow>[] = [
    { key: 'timestamp', label: 'Timestamp', render: (r) => <span className="font-mono text-xs">{r.timestamp}</span> },
    { key: 'username', label: 'User', render: (r) => <span className="font-mono font-medium">{r.username}</span> },
    { key: 'tcode', label: 'T-Code', render: (r) => <span className="font-mono font-semibold text-[#0070F2]">{r.tcode}</span> },
    { key: 'action', label: 'Action', render: (r) => r.action },
    { key: 'entity_type', label: 'Entity', render: (r) => <span className="font-mono text-xs">{r.entity_type}</span> },
    { key: 'document_number', label: 'Doc Number', render: (r) => <span className="font-mono">{r.document_number || r.entity_id}</span> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">System Governance &amp; Administration</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Configurable Number Ranges (SNRO), User &amp; Role Maintenance (SU01), and Audit Logs (AUT10)
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'snro', label: 'Number Ranges (SNRO)' },
            { id: 'su01', label: 'Users & RBAC (SU01)' },
            { id: 'aut10', label: 'Audit Logs (AUT10)' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeSubTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && <FeedbackBanner type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      {/* SNRO Number Ranges */}
      {tab === 'snro' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="px-4 py-2.5">Object</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5">Prefix</th>
                <th className="px-4 py-2.5 text-right">From</th>
                <th className="px-4 py-2.5 text-right">To</th>
                <th className="px-4 py-2.5 text-right">Current Status</th>
                <th className="px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ranges.map((r) => (
                <tr key={r.object_code} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{r.object_code}</td>
                  <td className="px-4 py-2.5">{r.description}</td>
                  <td className="px-4 py-2.5 font-mono">{r.prefix}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{r.min_number}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{r.max_number}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#0070F2]">{r.current_number}</td>
                  <td className="px-4 py-2.5">
                    {user?.role === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => setEditRange(r)}
                        className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                      >
                        Configure
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SU01 User & Role Maintenance */}
      {tab === 'su01' && (
        <div className="space-y-4">
          {user?.role !== 'ADMIN' ? (
            <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
              Signed in as <span className="font-mono font-semibold">{user?.username}</span> ({user?.role}). Only ADMIN users can manage SU01 user master records.
            </div>
          ) : (
            <>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setUserForm({ username: '', fullName: '', email: '', password: '', role: 'BUYER' });
                    setUserModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Create ERP User (SU01)
                </button>
              </div>
              <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="px-4 py-2.5">Username</th>
                      <th className="px-4 py-2.5">Full Name</th>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{u.username}</td>
                        <td className="px-4 py-2.5">{u.full_name}</td>
                        <td className="px-4 py-2.5 font-mono text-[#0070F2] font-medium">{u.role}</td>
                        <td className="px-4 py-2.5"><StatusTag status={u.is_active === 1 ? 'ACTIVE' : 'BLOCKED'} /></td>
                        <td className="px-4 py-2.5 flex items-center gap-2">
                          {u.id !== user.id && u.is_active === 1 && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await impersonateUser(u.id);
                                  setFeedback({ type: 'success', message: `Switched session to ${u.username} (${u.role}).` });
                                } catch (err) {
                                  setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Switch failed' });
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                            >
                              <ArrowRightLeft className="w-3 h-3" /> Test Role
                            </button>
                          )}
                          {u.id !== user.id && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/auth/users/${u.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ isActive: u.is_active !== 1 }),
                                });
                                load();
                              }}
                              className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                            >
                              {u.is_active === 1 ? 'Lock' : 'Unlock'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* AUT10 Audit Logs */}
      {tab === 'aut10' && (
        <DataTable
          data={auditLogs}
          columns={auditCols}
          searchPlaceholder="Filter by T-Code, user, action, or document..."
          searchableText={(r) => `${r.username} ${r.tcode} ${r.action} ${r.entity_type} ${r.document_number || ''}`}
        />
      )}

      {/* Create User Modal */}
      {userModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/auth/users', { method: 'POST', body: JSON.stringify(userForm) });
                setFeedback({ type: 'success', message: `User ${userForm.username} created with role ${userForm.role}.` });
                setUserModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'User creation failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Create ERP User (SU01)</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                <input required minLength={3} value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as ErpRole })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                  <option value="BUYER">BUYER (Procurement)</option>
                  <option value="APPROVER">APPROVER (PR/PO Release)</option>
                  <option value="WAREHOUSE">WAREHOUSE (MIGO / Inventory)</option>
                  <option value="AP_CLERK">AP_CLERK (MIRO Invoices)</option>
                  <option value="FINANCE">FINANCE (F-53 Payments / GL)</option>
                  <option value="ADMIN">ADMIN (Full Access)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input required value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 6 chars)</label>
              <input type="password" required minLength={6} value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setUserModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Create User</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit SNRO Modal */}
      {editRange && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch(`/api/reports/number-ranges/${editRange.object_code}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    prefix: editRange.prefix,
                    currentNumber: Number(editRange.current_number),
                    minNumber: Number(editRange.min_number),
                    maxNumber: Number(editRange.max_number),
                  }),
                });
                setFeedback({ type: 'success', message: `Number range ${editRange.object_code} updated (SNRO).` });
                setEditRange(null);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Update failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Configure Number Range — {editRange.object_code} (SNRO)</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Prefix</label>
                <input value={editRange.prefix} onChange={(e) => setEditRange({ ...editRange, prefix: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Current Number</label>
                <input type="number" value={editRange.current_number} onChange={(e) => setEditRange({ ...editRange, current_number: Number(e.target.value) })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">From Number</label>
                <input type="number" value={editRange.min_number} onChange={(e) => setEditRange({ ...editRange, min_number: Number(e.target.value) })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">To Number</label>
                <input type="number" value={editRange.max_number} onChange={(e) => setEditRange({ ...editRange, max_number: Number(e.target.value) })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditRange(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save Range</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
