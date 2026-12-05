import React, { useEffect, useState, useCallback } from 'react';
import { Download, FileDown } from 'lucide-react';
import { apiFetch, formatCurrency, formatNumber, downloadCsv } from '../lib/api';
import { downloadReportPdf, downloadPaymentPdf } from '../lib/pdfExport';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

type ReportId = 'stock' | 'movements' | 'vendorLedger' | 'poHistory' | 'grir' | 'invoices' | 'purchaseAnalysis' | 'payments';

const REPORT_TABS: Array<{ id: ReportId; label: string }> = [
  { id: 'stock', label: 'Stock Overview' },
  { id: 'movements', label: 'Material Movements' },
  { id: 'vendorLedger', label: 'Vendor Ledger' },
  { id: 'poHistory', label: 'PO History' },
  { id: 'grir', label: 'GR/IR Reconciliation' },
  { id: 'invoices', label: 'Invoice Register' },
  { id: 'purchaseAnalysis', label: 'Purchase Analysis' },
  { id: 'payments', label: 'Payment Register' },
];

export function ReportsPage({
  subTab,
  onChangeSubTab,
  onOpenDocFlow,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const activeReport: ReportId = REPORT_TABS.some((t) => t.id === subTab) ? (subTab as ReportId) : 'stock';
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [analysis, setAnalysis] = useState<{
    byVendor: Array<Record<string, unknown>>;
    byMaterialGroup: Array<Record<string, unknown>>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (activeReport === 'stock') {
        setRows(await apiFetch('/api/materials/stock-overview'));
      } else if (activeReport === 'movements') {
        setRows(await apiFetch('/api/materials/movements'));
      } else if (activeReport === 'vendorLedger') {
        const res = await apiFetch<{ summary: Array<Record<string, unknown>> }>('/api/finance/vendor-ledger');
        setRows(res.summary);
      } else if (activeReport === 'poHistory') {
        setRows(await apiFetch('/api/reports/po-history'));
      } else if (activeReport === 'grir') {
        setRows(await apiFetch('/api/reports/grir-reconciliation'));
      } else if (activeReport === 'invoices') {
        setRows(await apiFetch('/api/reports/invoice-register'));
      } else if (activeReport === 'purchaseAnalysis') {
        const res = await apiFetch<{
          byVendor: Array<Record<string, unknown>>;
          byMaterialGroup: Array<Record<string, unknown>>;
        }>('/api/reports/purchase-analysis');
        setAnalysis(res);
        setRows(res.byVendor);
      } else if (activeReport === 'payments') {
        setRows(await apiFetch('/api/reports/payment-register'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [activeReport]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const getColumns = (): ColumnDef<Record<string, unknown>>[] => {
    switch (activeReport) {
      case 'stock':
        return [
          { key: 'material_code', label: 'Material', render: (r) => <span className="font-mono font-semibold">{String(r.material_code)}</span> },
          { key: 'material_description', label: 'Description', render: (r) => String(r.material_description) },
          { key: 'plant_code', label: 'Plant/SLoc', render: (r) => <span className="font-mono">{String(r.plant_code)}/{String(r.sloc_code)}</span> },
          { key: 'stock_unrestricted', label: 'Unrestricted', align: 'right', render: (r) => <span className="font-mono">{formatNumber(Number(r.stock_unrestricted))}</span> },
          { key: 'stock_value', label: 'Value', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.stock_value))}</span> },
        ];
      case 'movements':
        return [
          { key: 'mat_doc_number', label: 'Mat Doc', render: (r) => <button type="button" onClick={() => onOpenDocFlow(String(r.mat_doc_number))} className="font-mono font-semibold text-[#0070F2] hover:underline">{String(r.mat_doc_number)}</button> },
          { key: 'posting_date', label: 'Date', render: (r) => <span className="font-mono">{String(r.posting_date)}</span> },
          { key: 'movement_type', label: 'Mvt', render: (r) => <span className="font-mono font-semibold">{String(r.movement_type)}</span> },
          { key: 'material_code', label: 'Material', render: (r) => `${String(r.material_code)} · ${String(r.material_description)}` },
          { key: 'quantity', label: 'Qty', align: 'right', render: (r) => <span className="font-mono">{formatNumber(Number(r.quantity))}</span> },
          { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(Number(r.amount))}</span> },
        ];
      case 'vendorLedger':
        return [
          { key: 'vendor_code', label: 'Vendor', render: (r) => <span className="font-mono font-semibold">{String(r.vendor_code)}</span> },
          { key: 'vendor_name', label: 'Supplier Name', render: (r) => String(r.vendor_name) },
          { key: 'total_invoiced', label: 'Total Invoiced', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(Number(r.total_invoiced))}</span> },
          { key: 'total_paid', label: 'Total Paid', align: 'right', render: (r) => <span className="font-mono text-emerald-700">{formatCurrency(Number(r.total_paid))}</span> },
          { key: 'outstanding_payable', label: 'Outstanding AP', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.outstanding_payable))}</span> },
        ];
      case 'poHistory':
        return [
          { key: 'po_number', label: 'PO Number', render: (r) => <button type="button" onClick={() => onOpenDocFlow(String(r.po_number))} className="font-mono font-semibold text-[#0070F2] hover:underline">{String(r.po_number)}</button> },
          { key: 'vendor_name', label: 'Vendor', render: (r) => String(r.vendor_name) },
          { key: 'material_code', label: 'Material', render: (r) => `${String(r.material_code)} · ${String(r.material_description)}` },
          { key: 'ordered_qty', label: 'Ordered', align: 'right', render: (r) => <span className="font-mono">{formatNumber(Number(r.ordered_qty))}</span> },
          { key: 'received_qty', label: 'Received', align: 'right', render: (r) => <span className="font-mono">{formatNumber(Number(r.received_qty))}</span> },
          { key: 'invoiced_qty', label: 'Invoiced', align: 'right', render: (r) => <span className="font-mono">{formatNumber(Number(r.invoiced_qty))}</span> },
          { key: 'ordered_value', label: 'PO Value', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.ordered_value))}</span> },
          { key: 'po_status', label: 'Status', render: (r) => <StatusTag status={String(r.po_status)} /> },
        ];
      case 'grir':
        return [
          { key: 'po_number', label: 'PO Number', render: (r) => <span className="font-mono font-semibold">{String(r.po_number)}</span> },
          { key: 'vendor_name', label: 'Vendor', render: (r) => String(r.vendor_name) },
          { key: 'material_code', label: 'Material', render: (r) => String(r.material_code) },
          { key: 'gr_value', label: 'GR Value', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(Number(r.gr_value))}</span> },
          { key: 'ir_value', label: 'IR Value', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(Number(r.ir_value))}</span> },
          { key: 'gr_ir_variance_value', label: 'Open GR/IR', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.gr_ir_variance_value))}</span> },
        ];
      case 'invoices':
        return [
          { key: 'invoice_doc_number', label: 'Invoice Doc', render: (r) => <button type="button" onClick={() => onOpenDocFlow(String(r.invoice_doc_number))} className="font-mono font-semibold text-[#0070F2] hover:underline">{String(r.invoice_doc_number)}</button> },
          { key: 'vendor_invoice_ref', label: 'Vendor Ref', render: (r) => <span className="font-mono">{String(r.vendor_invoice_ref)}</span> },
          { key: 'vendor_name', label: 'Vendor', render: (r) => String(r.vendor_name) },
          { key: 'gross_amount', label: 'Gross', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(Number(r.gross_amount))}</span> },
          { key: 'balance_due', label: 'Balance Due', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.balance_due))}</span> },
          { key: 'three_way_match_status', label: 'Match', render: (r) => <StatusTag status={String(r.three_way_match_status)} /> },
          { key: 'status', label: 'Status', render: (r) => <StatusTag status={String(r.status)} /> },
        ];
      case 'purchaseAnalysis':
        return [
          { key: 'vendor_code', label: 'Vendor Code', render: (r) => <span className="font-mono font-semibold">{String(r.vendor_code)}</span> },
          { key: 'vendor_name', label: 'Vendor Name', render: (r) => String(r.vendor_name) },
          { key: 'po_count', label: 'PO Count', align: 'right', render: (r) => <span className="font-mono">{formatNumber(Number(r.po_count))}</span> },
          { key: 'total_net_spend', label: 'Net Spend', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(Number(r.total_net_spend))}</span> },
          { key: 'total_gross_spend', label: 'Gross Spend', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.total_gross_spend))}</span> },
        ];
      case 'payments':
        return [
          { key: 'payment_doc_number', label: 'Payment Doc', render: (r) => <button type="button" onClick={() => onOpenDocFlow(String(r.payment_doc_number))} className="font-mono font-semibold text-[#0070F2] hover:underline">{String(r.payment_doc_number)}</button> },
          { key: 'payment_date', label: 'Date', render: (r) => <span className="font-mono">{String(r.payment_date)}</span> },
          { key: 'vendor_name', label: 'Vendor', render: (r) => String(r.vendor_name) },
          { key: 'payment_method', label: 'Method', render: (r) => <span className="font-mono">{String(r.payment_method)}</span> },
          { key: 'acc_doc_number', label: 'FI Doc', render: (r) => <span className="font-mono">{String(r.acc_doc_number || '—')}</span> },
          { key: 'total_amount', label: 'Amount', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(Number(r.total_amount))}</span> },
          { key: 'status', label: 'Status', render: (r) => <StatusTag status={String(r.status)} /> },
          {
            key: 'pdf',
            label: 'PDF',
            sortable: false,
            render: (r) => (
              <button
                type="button"
                onClick={() =>
                  downloadPaymentPdf({
                    payment_doc_number: String(r.payment_doc_number),
                    vendor_code: r.vendor_code ? String(r.vendor_code) : undefined,
                    vendor_name: String(r.vendor_name),
                    payment_date: String(r.payment_date),
                    payment_method: String(r.payment_method),
                    total_amount: Number(r.total_amount),
                    status: String(r.status),
                    acc_doc_number: r.acc_doc_number ? String(r.acc_doc_number) : undefined,
                  })
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
              >
                <FileDown className="w-3 h-3" /> PDF
              </button>
            ),
          },
        ];
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">ERP Reports &amp; Registers</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time operational &amp; financial reporting with CSV export
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const cols = getColumns().filter((c) => c.key !== 'pdf');
              const headers = cols.map((c) => c.label);
              const tableRows = rows.map((r) => cols.map((c) => String(r[c.key] ?? '')));
              const tabTitle = REPORT_TABS.find((t) => t.id === activeReport)?.label || activeReport;
              downloadReportPdf(tabTitle, `meridian_${activeReport}_report`, headers, tableRows);
            }}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => downloadCsv(`meridian_${activeReport}_report.csv`, rows)}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
        {REPORT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeSubTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              activeReport === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}

      {activeReport === 'purchaseAnalysis' && analysis && (
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Spend by Material Group</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {analysis.byMaterialGroup.map((g, idx) => (
              <div key={idx} className="border border-slate-200 rounded p-3">
                <div className="font-mono text-xs text-slate-500">{String(g.material_group)}</div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-900">
                  {formatCurrency(Number(g.total_spend))}
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {Number(g.po_count)} POs · {formatNumber(Number(g.total_qty))} units
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <DataTable
        data={rows}
        columns={getColumns()}
        loading={loading}
        searchPlaceholder="Search report rows..."
        searchableText={(r) => Object.values(r).join(' ')}
      />
    </div>
  );
}
