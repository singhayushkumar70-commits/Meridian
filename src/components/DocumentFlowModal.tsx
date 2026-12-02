import React, { useEffect, useState } from 'react';
import { GitBranch, ArrowRight, X, FileText } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface FlowLink {
  id: number;
  root_doc_type: string;
  root_doc_number: string;
  preceding_doc_type: string;
  preceding_doc_number: string;
  succeeding_doc_type: string;
  succeeding_doc_number: string;
  created_at: string;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  PR: 'Purchase Requisition',
  RFQ: 'Request for Quotation',
  PO: 'Purchase Order',
  MATDOC: 'Material Document',
  INVOICE: 'Supplier Invoice',
  PAYMENT: 'Vendor Payment',
  ACCDOC: 'Accounting Document',
};

export function DocumentFlowModal({
  docNumber,
  onClose,
}: {
  docNumber: string | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [rootDoc, setRootDoc] = useState<string>('');
  const [links, setLinks] = useState<FlowLink[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!docNumber) return;
    setLoading(true);
    setError(null);
    apiFetch<{ rootDocNumber: string; links: FlowLink[] }>(`/api/finance/doc-flow/${encodeURIComponent(docNumber)}`)
      .then((res) => {
        setRootDoc(res.rootDocNumber);
        setLinks(res.links);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load document flow'))
      .finally(() => setLoading(false));
  }, [docNumber]);

  if (!docNumber) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4">
      <div className="bg-white border border-slate-200 rounded-md w-full max-w-2xl shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <GitBranch className="w-4 h-4 text-[#0070F2]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">End-to-End Document Flow</h3>
              <p className="text-xs text-slate-500 font-mono">Selected Document: {docNumber}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200/60"
            aria-label="Close document flow"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-3">
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Tracing connected P2P documents...</div>
          ) : error ? (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded">{error}</div>
          ) : links.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No preceding or succeeding documents linked yet for <span className="font-mono font-medium">{docNumber}</span>.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-500">
                Root Transaction Chain: <span className="font-mono font-semibold text-slate-900">{rootDoc}</span>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded">
                {links.map((lk) => {
                  const isMatch =
                    lk.preceding_doc_number === docNumber || lk.succeeding_doc_number === docNumber;
                  return (
                    <div
                      key={lk.id}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                        isMatch ? 'bg-sky-50/60' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <div>
                          <div className="font-mono font-semibold text-slate-900">{lk.preceding_doc_number}</div>
                          <div className="text-[11px] text-slate-500">
                            {DOC_TYPE_LABELS[lk.preceding_doc_type] || lk.preceding_doc_type}
                          </div>
                        </div>
                      </div>

                      <ArrowRight className="w-4 h-4 text-[#0070F2] shrink-0" />

                      <div className="flex items-center gap-2 min-w-0 text-right">
                        <div>
                          <div className="font-mono font-semibold text-slate-900">{lk.succeeding_doc_number}</div>
                          <div className="text-[11px] text-slate-500">
                            {DOC_TYPE_LABELS[lk.succeeding_doc_type] || lk.succeeding_doc_type}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
