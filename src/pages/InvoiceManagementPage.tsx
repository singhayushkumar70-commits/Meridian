import React, { useEffect, useState, useCallback } from 'react';
import { FileCheck2, Unlock, RotateCcw, Lock, FileDown } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import { downloadInvoicePdf } from '../lib/pdfExport';
import type { SupplierInvoice, PurchaseOrder, Vendor } from '../types/erp';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

export function InvoiceManagementPage({
  subTab,
  onChangeSubTab,
  onOpenDocFlow,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // MIRO Form State
  const [docType, setDocType] = useState<'INVOICE' | 'CREDIT_MEMO' | 'DEBIT_MEMO'>('INVOICE');
  const [selectedPoId, setSelectedPoId] = useState<string>('');
  const [vendorCode, setVendorCode] = useState<string>('');
  const [vendorInvRef, setVendorInvRef] = useState<string>('');
  const [poItemId, setPoItemId] = useState<string>('');
  const [materialCode, setMaterialCode] = useState<string>('');
  const [qty, setQty] = useState<string>('1');
  const [unitPrice, setUnitPrice] = useState<string>('100');
  const [taxRate, setTaxRate] = useState<string>('10');
  const [manualBlock, setManualBlock] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, poRes, vRes] = await Promise.all([
        apiFetch<SupplierInvoice[]>('/api/invoices'),
        apiFetch<PurchaseOrder[]>('/api/procurement/pos'),
        apiFetch<Vendor[]>('/api/enterprise/vendors'),
      ]);
      setInvoices(invRes);
      setPos(poRes);
      setVendors(vRes);

      const candidatePo = poRes.find((p) => p.items.some((i) => i.received_qty > i.invoiced_qty)) || poRes.find((p) => p.release_status === 'RELEASED');
      if (candidatePo && !selectedPoId) {
        setSelectedPoId(String(candidatePo.id));
        setVendorCode(candidatePo.vendor_code);
        const it = candidatePo.items.find((i) => i.received_qty > i.invoiced_qty) || candidatePo.items[0];
        if (it) {
          setPoItemId(String(it.id));
          setMaterialCode(it.material_code);
          const uninvGr = Math.max(1, it.received_qty - it.invoiced_qty);
          setQty(String(it.received_qty > it.invoiced_qty ? uninvGr : it.quantity));
          setUnitPrice(String(it.net_price));
          setTaxRate(String(it.tax_rate));
        }
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load invoices' });
    } finally {
      setLoading(false);
    }
  }, [selectedPoId]);

  useEffect(() => {
    load();
  }, [load]);

  const tab = subTab === 'list' ? 'list' : 'create';
  const selectedPo = pos.find((p) => String(p.id) === selectedPoId);
  const selectedPoItem = selectedPo?.items.find((i) => String(i.id) === poItemId);

  const handleSelectPo = (poIdStr: string) => {
    setSelectedPoId(poIdStr);
    const po = pos.find((p) => String(p.id) === poIdStr);
    if (po) {
      setVendorCode(po.vendor_code);
      const it = po.items.find((i) => i.received_qty > i.invoiced_qty) || po.items[0];
      if (it) {
        setPoItemId(String(it.id));
        setMaterialCode(it.material_code);
        const avail = it.received_qty - it.invoiced_qty;
        setQty(String(avail > 0 ? avail : it.quantity));
        setUnitPrice(String(it.net_price));
        setTaxRate(String(it.tax_rate));
      }
    }
  };

  // Live 3-way match preview
  const qNum = Number(qty || 0);
  const pNum = Number(unitPrice || 0);
  const tNum = Number(taxRate || 0);
  const lineNet = Number((qNum * pNum).toFixed(2));
  const lineTax = Number((lineNet * (tNum / 100)).toFixed(2));
  const lineGross = Number((lineNet + lineTax).toFixed(2));

  let previewMatch = 'MATCHED';
  if (selectedPoItem && docType === 'INVOICE') {
    const availGr = Number((selectedPoItem.received_qty - selectedPoItem.invoiced_qty).toFixed(4));
    if (selectedPoItem.received_qty <= 0) previewMatch = 'NO_GR (Will Block)';
    else if (qNum > availGr + 0.0001) previewMatch = `QTY_VARIANCE (Open GR: ${availGr})`;
    else if (Math.abs(pNum - selectedPoItem.net_price) > 0.01) previewMatch = `PRICE_VARIANCE (PO: $${selectedPoItem.net_price})`;
  }

  const handlePostMiro = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiFetch<{
        invoiceDocNumber: string;
        status: string;
        threeWayMatchStatus: string;
        blockReason: string;
        accDocNumber: string | null;
      }>('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          vendorInvoiceRef: vendorInvRef,
          docType,
          vendorCode,
          poId: selectedPoId ? Number(selectedPoId) : null,
          manualBlock,
          items: [
            {
              poItemId: poItemId ? Number(poItemId) : null,
              materialCode,
              quantity: qNum,
              unitPrice: pNum,
              taxRate: tNum,
            },
          ],
        }),
      });
      setFeedback({
        type: res.status === 'BLOCKED' ? 'error' : 'success',
        message:
          res.status === 'BLOCKED'
            ? `Invoice ${res.invoiceDocNumber} created as BLOCKED: ${res.blockReason}. Release in MRBR.`
            : `Invoice ${res.invoiceDocNumber} verified (${res.threeWayMatchStatus}) & posted! Accounting Doc: ${res.accDocNumber}.`,
      });
      setVendorInvRef('');
      onChangeSubTab('list');
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'MIRO verification failed' });
    }
  };

  const invCols: ColumnDef<SupplierInvoice>[] = [
    {
      key: 'invoice_doc_number',
      label: 'Invoice Doc',
      render: (r) => (
        <button type="button" onClick={() => onOpenDocFlow(r.invoice_doc_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
          {r.invoice_doc_number}
        </button>
      ),
    },
    { key: 'vendor_invoice_ref', label: 'Vendor Ref', render: (r) => <span className="font-mono">{r.vendor_invoice_ref}</span> },
    { key: 'doc_type', label: 'Type', render: (r) => <span className="text-xs font-mono">{r.doc_type}</span> },
    { key: 'vendor_name', label: 'Vendor', render: (r) => <span><span className="font-mono text-xs text-slate-500">{r.vendor_code}</span> · {r.vendor_name}</span> },
    { key: 'po_number', label: 'PO Ref', render: (r) => r.po_number ? <button type="button" onClick={() => onOpenDocFlow(r.po_number!)} className="font-mono text-[#0070F2] hover:underline">{r.po_number}</button> : '—' },
    { key: 'gross_amount', label: 'Gross Amount', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(r.gross_amount)}</span> },
    { key: 'paid_amount', label: 'Paid', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(r.paid_amount)}</span> },
    { key: 'three_way_match_status', label: '3-Way Match', render: (r) => <StatusTag status={r.three_way_match_status} /> },
    { key: 'status', label: 'Status', render: (r) => <StatusTag status={r.status} /> },
    {
      key: 'actions',
      label: 'MRBR / MR8M',
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {r.status === 'BLOCKED' && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await apiFetch<{ accDocNumber: string }>(`/api/invoices/${r.id}/release`, { method: 'POST' });
                  setFeedback({ type: 'success', message: `Invoice ${r.invoice_doc_number} released (MRBR). AccDoc: ${res.accDocNumber}` });
                  load();
                } catch (err) {
                  setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Release failed' });
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-white bg-emerald-700 rounded hover:bg-emerald-800"
            >
              <Unlock className="w-3 h-3" /> Release
            </button>
          )}
          {r.status === 'POSTED' && r.paid_amount === 0 && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiFetch(`/api/invoices/${r.id}/block`, { method: 'POST', body: JSON.stringify({ reason: 'Manual AP audit hold' }) });
                  setFeedback({ type: 'success', message: `Invoice ${r.invoice_doc_number} blocked for payment.` });
                  load();
                } catch (err) {
                  setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Block failed' });
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
            >
              <Lock className="w-3 h-3" /> Block
            </button>
          )}
          {r.status !== 'REVERSED' && r.paid_amount === 0 && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await apiFetch<{ revAccNumber: string | null }>(`/api/invoices/${r.id}/reverse`, { method: 'POST' });
                  setFeedback({ type: 'success', message: `Invoice ${r.invoice_doc_number} reversed (MR8M)${res.revAccNumber ? ` · AccDoc ${res.revAccNumber}` : ''}.` });
                  load();
                } catch (err) {
                  setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Reversal failed' });
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-red-300 text-red-700 rounded hover:bg-red-50"
            >
              <RotateCcw className="w-3 h-3" /> Reverse
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadInvoicePdf(r)}
            title={`Download ${r.invoice_doc_number} PDF`}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
          >
            <FileDown className="w-3 h-3" /> PDF
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Invoice Management &amp; Verification</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            MIRO Three-Way Matching (PO · GR · Invoice), Duplicate Detection, GST Tax, MRBR Release &amp; MR8M Reversal
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          <button
            type="button"
            onClick={() => onChangeSubTab('create')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              tab === 'create' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Enter Invoice (MIRO)
          </button>
          <button
            type="button"
            onClick={() => onChangeSubTab('list')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              tab === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Invoice Register &amp; MRBR ({invoices.length})
          </button>
        </div>
      </div>

      {feedback && <FeedbackBanner type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      {tab === 'create' ? (
        <form onSubmit={handlePostMiro} className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-slate-100 pb-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Type</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as typeof docType)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                <option value="INVOICE">Supplier Invoice</option>
                <option value="CREDIT_MEMO">Credit Note / Memo</option>
                <option value="DEBIT_MEMO">Debit Note / Subsequent Debit</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Purchase Order Reference</label>
              <select
                value={selectedPoId}
                onChange={(e) => handleSelectPo(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                <option value="">-- Select Purchase Order --</option>
                {pos.filter((p) => p.status !== 'CANCELLED').map((p) => (
                  <option key={p.id} value={p.id}>{p.po_number} — {p.vendor_name} ({p.status})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Invoice Reference (Duplicate Checked)</label>
              <input
                required
                value={vendorInvRef}
                onChange={(e) => setVendorInvRef(e.target.value)}
                placeholder="INV-2026-9901"
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
              />
            </div>
          </div>

          {/* Three-Way Match Comparison Panel */}
          {selectedPoItem && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-slate-500">PO Ordered Qty / Price</div>
                <div className="mt-1 font-mono font-semibold text-slate-900">
                  {selectedPoItem.quantity} {selectedPoItem.uom} @ {formatCurrency(selectedPoItem.net_price)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">GR Received Qty (MIGO)</div>
                <div className="mt-1 font-mono font-semibold text-slate-900">
                  {selectedPoItem.received_qty} {selectedPoItem.uom} (Invoiced: {selectedPoItem.invoiced_qty})
                </div>
              </div>
              <div>
                <div className="text-slate-500">Live 3-Way Match Status</div>
                <div className="mt-1 font-mono font-semibold text-slate-900">{previewMatch}</div>
              </div>
              <div>
                <div className="text-slate-500">Calculated Gross + GST</div>
                <div className="mt-1 font-mono font-semibold text-[#0070F2]">
                  {formatCurrency(lineGross)} (Tax: {formatCurrency(lineTax)})
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
              <select value={vendorCode} onChange={(e) => setVendorCode(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {vendors.map((v) => <option key={v.code} value={v.code}>{v.code} — {v.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Qty</label>
              <input type="number" step="0.01" required value={qty} onChange={(e) => setQty(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit Price ($)</label>
              <input type="number" step="0.01" required value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GST / Tax Rate (%)</label>
              <input type="number" step="0.1" required value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={manualBlock} onChange={(e) => setManualBlock(e.target.checked)} />
              Set Manual Payment Block (requires MRBR release before F-53 payment)
            </label>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <FileCheck2 className="w-4 h-4" />
              Verify &amp; Post Invoice (MIRO)
            </button>
          </div>
        </form>
      ) : (
        <DataTable
          data={invoices}
          columns={invCols}
          loading={loading}
          searchPlaceholder="Search invoice doc, vendor ref, PO number, or status..."
          searchableText={(r) => `${r.invoice_doc_number} ${r.vendor_invoice_ref} ${r.vendor_name} ${r.po_number || ''} ${r.status}`}
        />
      )}
    </div>
  );
}
