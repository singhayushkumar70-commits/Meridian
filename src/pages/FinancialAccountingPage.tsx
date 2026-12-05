import React, { useEffect, useState, useCallback } from 'react';
import { CreditCard, FileDown } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import { downloadAccountingDocPdf, downloadPaymentPdf } from '../lib/pdfExport';
import type { SupplierInvoice, Vendor } from '../types/erp';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

interface PaymentRecord {
  id: number;
  payment_doc_number: string;
  company_code: string;
  vendor_code: string;
  vendor_name: string;
  payment_date: string;
  payment_method: string;
  bank_account_code: string;
  total_amount: number;
  status: string;
  acc_doc_number?: string;
  allocations?: Array<{
    invoice_doc_number: string;
    vendor_invoice_ref?: string;
    gross_amount?: number;
    allocated_amount: number;
  }>;
}

interface GlAccount {
  account_code: string;
  account_name: string;
  account_type: string;
  balance: number;
}

interface AccountDet {
  valuation_class: string;
  transaction_key: string;
  gl_account_code: string;
  account_name: string;
}

interface AccountingDoc {
  id: number;
  acc_doc_number: string;
  company_code: string;
  posting_date: string;
  doc_type: string;
  reference_doc_type: string;
  reference_doc_number: string;
  header_text: string;
  items: Array<{
    id: number;
    line_no: number;
    gl_account_code: string;
    account_name: string;
    vendor_code: string | null;
    debit_credit: 'D' | 'C';
    amount: number;
    item_text: string;
  }>;
}

interface VendorSummary {
  vendor_code: string;
  vendor_name: string;
  payment_terms: string;
  total_invoiced: number;
  total_paid: number;
  outstanding_payable: number;
}

interface GrIrRow {
  po_number: string;
  vendor_name: string;
  material_code: string;
  material_description: string;
  received_qty: number;
  invoiced_qty: number;
  gr_value: number;
  ir_value: number;
  gr_ir_variance_qty: number;
  gr_ir_variance_value: number;
}

export function FinancialAccountingPage({
  subTab,
  onChangeSubTab,
  onOpenDocFlow,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const [glAccounts, setGlAccounts] = useState<GlAccount[]>([]);
  const [acctDet, setAcctDet] = useState<AccountDet[]>([]);
  const [accDocs, setAccDocs] = useState<AccountingDoc[]>([]);
  const [vendorSummary, setVendorSummary] = useState<VendorSummary[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [grirRows, setGrirRows] = useState<GrIrRow[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // F-53 Payment Form
  const [payVendor, setPayVendor] = useState('');
  const [payMethod, setPayMethod] = useState<'ACH' | 'WIRE' | 'CHECK'>('ACH');
  const [allocMap, setAllocMap] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const [glRes, adRes, vlRes, invRes, vRes, grirRes, payRes] = await Promise.all([
        apiFetch<{ accounts: GlAccount[]; determination: AccountDet[] }>('/api/finance/gl-accounts'),
        apiFetch<AccountingDoc[]>('/api/finance/accounting-docs'),
        apiFetch<{ summary: VendorSummary[] }>('/api/finance/vendor-ledger'),
        apiFetch<SupplierInvoice[]>('/api/invoices'),
        apiFetch<Vendor[]>('/api/enterprise/vendors'),
        apiFetch<GrIrRow[]>('/api/reports/grir-reconciliation'),
        apiFetch<PaymentRecord[]>('/api/finance/payments'),
      ]);
      setGlAccounts(glRes.accounts);
      setAcctDet(glRes.determination);
      setAccDocs(adRes);
      setVendorSummary(vlRes.summary);
      setInvoices(invRes);
      setVendors(vRes);
      setGrirRows(grirRes);
      setPayments(payRes);

      const vendorWithOpen = vlRes.summary.find((s) => s.outstanding_payable > 0);
      if (vendorWithOpen && !payVendor) {
        setPayVendor(vendorWithOpen.vendor_code);
      } else if (vRes[0] && !payVendor) {
        setPayVendor(vRes[0].code);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load financial data' });
    }
  }, [payVendor]);

  useEffect(() => {
    load();
  }, [load]);

  const tab = ['pay', 'ledger', 'accdocs', 'gl', 'grir'].includes(subTab) ? subTab : 'pay';

  const openVendorInvoices = invoices.filter(
    (inv) =>
      inv.vendor_code === payVendor &&
      (inv.status === 'POSTED' || inv.status === 'PARTIALLY_PAID') &&
      inv.gross_amount - inv.paid_amount > 0.01
  );

  const handlePostPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const allocations = openVendorInvoices
      .map((inv) => ({
        invoiceId: inv.id,
        amount: Number(allocMap[inv.id] ?? 0),
      }))
      .filter((a) => a.amount > 0);

    if (allocations.length === 0) {
      setFeedback({ type: 'error', message: 'Enter a payment allocation amount for at least one open invoice.' });
      return;
    }

    try {
      const res = await apiFetch<{ paymentDocNumber: string; accDocNumber: string; totalPayment: number }>(
        '/api/finance/payments',
        {
          method: 'POST',
          body: JSON.stringify({
            vendorCode: payVendor,
            paymentMethod: payMethod,
            allocations,
          }),
        }
      );
      setFeedback({
        type: 'success',
        message: `Posted Vendor Payment ${res.paymentDocNumber} (${formatCurrency(res.totalPayment)}) & Accounting Doc ${res.accDocNumber}. AP Liability cleared.`,
      });
      setAllocMap({});
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Payment posting failed' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Financial Accounting (FI-AP / GL)</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Outgoing Payments (F-53), Vendor Ledger (FBL1N), Accounting Docs (FB03), GL &amp; Account Determination (FS10N) &amp; GR/IR (MB5S)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'pay', label: 'Post Payment (F-53)' },
            { id: 'ledger', label: 'Vendor Ledger (FBL1N)' },
            { id: 'accdocs', label: 'Accounting Docs (FB03)' },
            { id: 'gl', label: 'GL Accounts (FS10N)' },
            { id: 'grir', label: 'GR/IR Clearing (MB5S)' },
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

      {/* F-53 Vendor Payment Processing */}
      {tab === 'pay' && (
        <div className="space-y-4">
          <form onSubmit={handlePostPayment} className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-slate-100 pb-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Account</label>
                <select
                  value={payVendor}
                  onChange={(e) => {
                    setPayVendor(e.target.value);
                    setAllocMap({});
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {vendors.map((v) => (
                    <option key={v.code} value={v.code}>
                      {v.code} — {v.name} (Open: {formatCurrency(v.open_payable ?? 0)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  <option value="ACH">ACH Electronic Transfer</option>
                  <option value="WIRE">Bank Wire Transfer</option>
                  <option value="CHECK">Corporate Check</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bank Clearing GL Account</label>
                <input disabled value="113100 — Bank Outgoing Clearing" className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded bg-slate-50 font-mono" />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-800">Open Posted Invoices Eligible for Clearing</h3>
              {openVendorInvoices.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded">
                  No open payable invoices for vendor <span className="font-mono font-semibold">{payVendor}</span>. (Blocked invoices must be released in MRBR first.)
                </div>
              ) : (
                <div className="border border-slate-200 rounded divide-y divide-slate-100">
                  {openVendorInvoices.map((inv) => {
                    const openBal = Number((inv.gross_amount - inv.paid_amount).toFixed(2));
                    return (
                      <div key={inv.id} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-900">{inv.invoice_doc_number}</span>
                            <span className="font-mono text-slate-500">Ref: {inv.vendor_invoice_ref}</span>
                            <StatusTag status={inv.status} />
                          </div>
                          <div className="mt-1 text-slate-500 font-mono">
                            Gross: {formatCurrency(inv.gross_amount)} · Paid: {formatCurrency(inv.paid_amount)} · Open Due: {formatCurrency(openBal)} · Due: {inv.due_date}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setAllocMap({ ...allocMap, [inv.id]: String(openBal) })}
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                          >
                            Pay Full
                          </button>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={openBal}
                            value={allocMap[inv.id] ?? ''}
                            onChange={(e) => setAllocMap({ ...allocMap, [inv.id]: e.target.value })}
                            placeholder="0.00"
                            className="w-32 px-2.5 py-1.5 border border-slate-300 rounded font-mono text-right"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={openVendorInvoices.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8] disabled:opacity-40"
              >
                <CreditCard className="w-4 h-4" />
                Post Outgoing Payment (F-53)
              </button>
            </div>
          </form>

          {payments.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                Posted Vendor Payments &amp; Remittance Advice ({payments.length})
              </div>
              <div className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <div key={p.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => onOpenDocFlow(p.payment_doc_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
                          {p.payment_doc_number}
                        </button>
                        <StatusTag status={p.status} />
                        <span className="font-medium text-slate-900">{p.vendor_name}</span>
                      </div>
                      <div className="mt-0.5 text-slate-500 font-mono">
                        {p.payment_date} · {p.payment_method} · FI Doc: {p.acc_doc_number || '—'}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-semibold text-slate-900">{formatCurrency(p.total_amount)}</span>
                      <button
                        type="button"
                        onClick={() => downloadPaymentPdf(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                      >
                        <FileDown className="w-3 h-3" /> PDF
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* FBL1N Vendor Ledger */}
      {tab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="px-4 py-2.5">Vendor</th>
                <th className="px-4 py-2.5">Terms</th>
                <th className="px-4 py-2.5 text-right">Total Invoiced</th>
                <th className="px-4 py-2.5 text-right">Total Paid</th>
                <th className="px-4 py-2.5 text-right">Outstanding Payable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vendorSummary.map((v) => (
                <tr key={v.vendor_code} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <span className="font-mono font-semibold text-slate-900">{v.vendor_code}</span> · {v.vendor_name}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{v.payment_terms}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatCurrency(v.total_invoiced)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatCurrency(v.total_paid)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatCurrency(v.outstanding_payable)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* FB03 Accounting Documents */}
      {tab === 'accdocs' && (
        <div className="space-y-3">
          {accDocs.map((ad) => (
            <div key={ad.id} className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <button type="button" onClick={() => onOpenDocFlow(ad.acc_doc_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
                    {ad.acc_doc_number}
                  </button>
                  <span className="font-mono px-1.5 py-0.5 bg-slate-200/70 rounded text-slate-800">{ad.doc_type}</span>
                  <span className="text-slate-700">{ad.header_text}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-slate-500">
                    {ad.posting_date} · Ref: {ad.reference_doc_number}
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadAccountingDocPdf(ad)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                  >
                    <FileDown className="w-3 h-3" /> PDF
                  </button>
                </div>
              </div>
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-slate-100">
                  {ad.items.map((ln) => (
                    <tr key={ln.id}>
                      <td className="px-4 py-2 font-mono w-16 text-slate-500">#{ln.line_no}</td>
                      <td className="px-4 py-2 font-mono font-medium text-slate-900">{ln.gl_account_code}</td>
                      <td className="px-4 py-2 text-slate-700">{ln.account_name}</td>
                      <td className="px-4 py-2 text-slate-500">{ln.item_text}</td>
                      <td className="px-4 py-2 text-right font-mono w-28">
                        {ln.debit_credit === 'D' ? formatCurrency(ln.amount) : ''}
                      </td>
                      <td className="px-4 py-2 text-right font-mono w-28">
                        {ln.debit_credit === 'C' ? formatCurrency(ln.amount) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* FS10N GL Balances & OBYC Account Determination */}
      {tab === 'gl' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
              General Ledger Account Balances (FS10N)
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {glAccounts.map((g) => (
                <div key={g.account_code} className="px-4 py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{g.account_code}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span>{g.account_name}</span>
                  </div>
                  <div className="text-right font-mono">
                    <span className="text-[11px] text-slate-400 mr-3">{g.account_type}</span>
                    <span className="font-semibold text-slate-900">{formatCurrency(g.balance)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
              Automatic Account Determination (OBYC)
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {acctDet.map((d, idx) => (
                <div key={idx} className="px-4 py-2 flex items-center justify-between">
                  <span className="font-mono">
                    ValClass <span className="font-semibold">{d.valuation_class}</span> · Key{' '}
                    <span className="font-semibold text-[#0070F2]">{d.transaction_key}</span>
                  </span>
                  <span className="font-mono text-slate-700">
                    {d.gl_account_code} ({d.account_name})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MB5S GR/IR Reconciliation */}
      {tab === 'grir' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="px-4 py-2.5">PO Number</th>
                <th className="px-4 py-2.5">Material</th>
                <th className="px-4 py-2.5 text-right">GR Qty</th>
                <th className="px-4 py-2.5 text-right">IR Qty</th>
                <th className="px-4 py-2.5 text-right">GR Value</th>
                <th className="px-4 py-2.5 text-right">IR Value</th>
                <th className="px-4 py-2.5 text-right">Open GR/IR Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {grirRows.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#0070F2]">
                    <button type="button" onClick={() => onOpenDocFlow(r.po_number)} className="hover:underline">
                      {r.po_number}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">{r.material_code} · {r.material_description}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{r.received_qty}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{r.invoiced_qty}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(r.gr_value)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(r.ir_value)}</td>
                  <td className={`px-4 py-2.5 text-right font-mono font-semibold ${Math.abs(r.gr_ir_variance_value) > 0.01 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {formatCurrency(r.gr_ir_variance_value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
