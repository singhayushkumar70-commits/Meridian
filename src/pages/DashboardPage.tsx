import React, { useEffect, useState, useCallback } from 'react';
import { ArrowRight, Check, RefreshCw, GitBranch } from 'lucide-react';
import { apiFetch, formatCurrency, formatNumber } from '../lib/api';
import type { DashboardData } from '../types/erp';
import type { ModuleId } from '../lib/tcodeRegistry';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

const P2P_STEPS: Array<{ step: string; label: string; tcode: string; module: ModuleId; subTab: string }> = [
  { step: '01', label: 'Material Master', tcode: 'MM01', module: 'materials', subTab: 'master' },
  { step: '02', label: 'Vendor Master', tcode: 'XK01', module: 'enterprise', subTab: 'vendors' },
  { step: '03', label: 'Purchase Req', tcode: 'ME51N', module: 'procurement', subTab: 'prs' },
  { step: '04', label: 'Approve PR', tcode: 'ME54N', module: 'procurement', subTab: 'prs' },
  { step: '05', label: 'RFQ Compare', tcode: 'ME49', module: 'procurement', subTab: 'rfqs' },
  { step: '06', label: 'Create PO', tcode: 'ME21N', module: 'procurement', subTab: 'pos' },
  { step: '07', label: 'Release PO', tcode: 'ME29N', module: 'procurement', subTab: 'pos' },
  { step: '08', label: 'Goods Receipt', tcode: 'MIGO', module: 'inventory', subTab: 'migo' },
  { step: '09', label: 'Invoice (3-Way)', tcode: 'MIRO', module: 'invoices', subTab: 'create' },
  { step: '10', label: 'Vendor Payment', tcode: 'F-53', module: 'finance', subTab: 'pay' },
];

export function DashboardPage({
  onNavigate,
  onOpenDocFlow,
}: {
  onNavigate: (module: ModuleId, subTab?: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardData>('/api/reports/dashboard');
      setData(res);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load dashboard' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleQuickApprovePr = async (id: number, prNumber: string) => {
    try {
      await apiFetch(`/api/procurement/prs/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'APPROVED' }),
      });
      setFeedback({ type: 'success', message: `PR ${prNumber} approved (ME54N).` });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'PR approval failed' });
    }
  };

  const handleQuickReleasePo = async (id: number, poNumber: string) => {
    try {
      await apiFetch(`/api/procurement/pos/${id}/release`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'RELEASED' }),
      });
      setFeedback({ type: 'success', message: `PO ${poNumber} released for Goods Receipt (ME29N).` });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'PO release failed' });
    }
  };

  const handleQuickReleaseInvoice = async (id: number, invNumber: string) => {
    try {
      await apiFetch(`/api/invoices/${id}/release`, { method: 'POST' });
      setFeedback({ type: 'success', message: `Invoice ${invNumber} released & posted to GL (MRBR).` });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Invoice release failed' });
    }
  };

  const k = data?.kpis;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Procure-to-Pay Operations Cockpit
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time MM &amp; FI integration · Company Code 1000 · Meridian Manufacturing Corp
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenDocFlow('PO45000001')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
          >
            <GitBranch className="w-3.5 h-3.5 text-[#0070F2]" />
            Trace Sample P2P Cycle
          </button>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Purchase Orders', value: k ? formatNumber(k.totalPos) : '—', meta: `${k?.openPos ?? 0} open`, action: () => onNavigate('procurement', 'pos') },
          { label: 'Pending Requisitions', value: k ? formatNumber(k.pendingPrs) : '—', meta: 'Awaiting ME54N', action: () => onNavigate('procurement', 'prs') },
          { label: 'Total Inventory Value', value: k ? formatCurrency(k.totalInventoryValue) : '—', meta: `${k?.goodsReceipts ?? 0} GR posted`, action: () => onNavigate('materials', 'stock') },
          { label: 'Pending / Blocked Inv.', value: k ? `${k.pendingInvoices} / ${k.blockedInvoices}` : '—', meta: 'MIRO & MRBR', action: () => onNavigate('invoices', 'list') },
          { label: 'Vendor Outstanding AP', value: k ? formatCurrency(k.vendorOutstanding) : '—', meta: `${k?.completedPayments ?? 0} payments (${formatCurrency(k?.totalPaidAmount ?? 0)})`, action: () => onNavigate('finance', 'pay') },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.action}
            className="bg-white border border-slate-200 rounded-md p-4 text-left hover:border-[#0070F2]/50 transition-colors"
          >
            <div className="text-xs text-slate-500">{card.label}</div>
            <div className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {card.value}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">{card.meta}</div>
          </button>
        ))}
      </div>

      {/* Connected End-to-End P2P Process Map */}
      <section className="bg-white border border-slate-200 rounded-md p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900">End-to-End Procure-to-Pay Transaction Flow</h2>
          <span className="text-xs text-slate-500">Click any step to launch T-Code</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
          {P2P_STEPS.map((st, idx) => (
            <button
              key={st.tcode}
              type="button"
              onClick={() => onNavigate(st.module, st.subTab)}
              className="group relative border border-slate-200 rounded p-2.5 text-left bg-slate-50/50 hover:bg-sky-50/70 hover:border-[#0070F2]/50 transition-colors"
            >
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                <span>{st.step}</span>
                {idx < P2P_STEPS.length - 1 && <ArrowRight className="w-3 h-3 text-slate-300 group-hover:text-[#0070F2]" />}
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-900 leading-tight">{st.label}</div>
              <div className="mt-1 text-[11px] font-mono text-[#0070F2]">{st.tcode}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Worklist & Recent Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Approval & Exception Worklist */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Approval &amp; Exception Worklist</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {(data?.approvals.prsAwaiting.length ?? 0) +
                (data?.approvals.posAwaiting.length ?? 0) +
                (data?.approvals.blockedInvList.length ?? 0)}{' '}
              pending items
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {data?.approvals.prsAwaiting.map((pr) => (
              <div key={`pr-${pr.id}`} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{pr.pr_number}</span>
                    <StatusTag status="PENDING_APPROVAL" />
                  </div>
                  <div className="mt-0.5 text-slate-500 truncate">
                    PR by {pr.requester_name} · Plant {pr.plant_code} · {pr.notes || 'No remarks'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleQuickApprovePr(pr.id, pr.pr_number)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8] shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  Approve (ME54N)
                </button>
              </div>
            ))}

            {data?.approvals.posAwaiting.map((po) => (
              <div key={`po-${po.id}`} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{po.po_number}</span>
                    <StatusTag status="PENDING_RELEASE" />
                  </div>
                  <div className="mt-0.5 text-slate-500 truncate">
                    {po.vendor_name} · {formatCurrency(po.total_gross_value)} · {po.doc_date}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleQuickReleasePo(po.id, po.po_number)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8] shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  Release PO (ME29N)
                </button>
              </div>
            ))}

            {data?.approvals.blockedInvList.map((inv) => (
              <div key={`inv-${inv.id}`} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{inv.invoice_doc_number}</span>
                    <StatusTag status="BLOCKED" />
                  </div>
                  <div className="mt-0.5 text-slate-500 truncate">
                    {inv.vendor_name} · {formatCurrency(inv.gross_amount)} · {inv.block_reason}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleQuickReleaseInvoice(inv.id, inv.invoice_doc_number)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 shrink-0"
                >
                  Release (MRBR)
                </button>
              </div>
            ))}

            {!loading &&
              (data?.approvals.prsAwaiting.length ?? 0) === 0 &&
              (data?.approvals.posAwaiting.length ?? 0) === 0 &&
              (data?.approvals.blockedInvList.length ?? 0) === 0 && (
                <div className="px-4 py-8 text-center text-slate-500">
                  All purchase requisitions, orders, and invoices are processed.
                </div>
              )}
          </div>
        </section>

        {/* Recent Audit Trail */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Transactions (AUT10)</h2>
            <button
              type="button"
              onClick={() => onNavigate('system', 'aut10')}
              className="text-xs font-medium text-[#0070F2] hover:underline"
            >
              View All
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {data?.recentAudit.length === 0 ? (
              <div className="px-4 py-8 text-center text-slate-500">No session activity recorded yet.</div>
            ) : (
              data?.recentAudit.map((log) => (
                <div key={log.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-[#0070F2]">{log.tcode}</span>
                      <span className="text-slate-800 truncate">{log.action}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {log.username} · {log.timestamp}
                    </div>
                  </div>
                  {log.document_number && (
                    <button
                      type="button"
                      onClick={() => onOpenDocFlow(log.document_number!)}
                      className="font-mono text-[11px] font-medium text-slate-700 hover:text-[#0070F2] underline shrink-0"
                    >
                      {log.document_number}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
