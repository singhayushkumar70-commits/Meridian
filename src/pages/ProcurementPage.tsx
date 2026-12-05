import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Check, XCircle, ArrowRightCircle, Award, FileDown } from 'lucide-react';
import { apiFetch, formatCurrency, formatNumber } from '../lib/api';
import {
  downloadPurchaseReqPdf,
  downloadPurchaseOrderPdf,
  downloadRfqPdf,
  downloadOutlineAgreementPdf,
} from '../lib/pdfExport';
import type {
  PurchaseRequisition,
  PurchaseOrder,
  Vendor,
  Material,
  Plant,
  StorageLocation,
  PurchasingGroup,
} from '../types/erp';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

interface RfqRecord {
  id: number;
  rfq_number: string;
  pr_number?: string;
  deadline_date: string;
  status: string;
  items: Array<{ id: number; item_no: number; material_code: string; material_description: string; plant_code: string; quantity: number; uom: string; target_price: number }>;
  vendors: Array<{
    id: number;
    vendor_code: string;
    vendor_name: string;
    quotation_status: string;
    total_quoted_value: number;
    quotations: Array<{ rfq_item_id: number; quoted_price: number; lead_time_days: number; remarks: string }>;
  }>;
}

interface PirRecord {
  id: number;
  pir_number: string;
  vendor_code: string;
  vendor_name: string;
  material_code: string;
  material_description: string;
  plant_code: string;
  net_price: number;
  planned_delivery_days: number;
  min_order_qty: number;
}

interface SourceListRecord {
  id: number;
  material_code: string;
  material_description: string;
  plant_code: string;
  vendor_code: string;
  vendor_name: string;
  valid_from: string;
  valid_to: string;
  is_fixed: number;
  is_blocked: number;
}

interface AgreementRecord {
  id: number;
  agreement_number: string;
  agreement_type: 'CONTRACT' | 'SCHEDULING_AGREEMENT';
  vendor_code: string;
  vendor_name: string;
  valid_from: string;
  valid_to: string;
  target_value: number;
  released_value: number;
  status: string;
  items: Array<{ id: number; material_code: string; material_description: string; target_qty: number; net_price: number }>;
}

export function ProcurementPage({
  subTab,
  onChangeSubTab,
  onOpenDocFlow,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const [prs, setPrs] = useState<PurchaseRequisition[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [rfqs, setRfqs] = useState<RfqRecord[]>([]);
  const [pirs, setPirs] = useState<PirRecord[]>([]);
  const [sourceList, setSourceList] = useState<SourceListRecord[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [slocs, setSlocs] = useState<StorageLocation[]>([]);
  const [pgroups, setPgroups] = useState<PurchasingGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // Modals
  const [prModal, setPrModal] = useState(false);
  const [prForm, setPrForm] = useState({
    plantCode: '1000',
    purchasingGroupCode: '001',
    notes: '',
    materialCode: '',
    storageLocationId: '1',
    quantity: '50',
    estimatedPrice: '100',
  });

  const [convertPrModal, setConvertPrModal] = useState<PurchaseRequisition | null>(null);
  const [convertVendor, setConvertVendor] = useState('');

  const [poModal, setPoModal] = useState(false);
  const [poForm, setPoForm] = useState({
    vendorCode: '',
    purchasingGroupCode: '001',
    materialCode: '',
    plantCode: '1000',
    storageLocationId: '1',
    quantity: '50',
    netPrice: '100',
  });

  const [rfqModal, setRfqModal] = useState(false);
  const [rfqForm, setRfqForm] = useState({
    prId: '',
    purchasingGroupCode: '001',
    materialCode: '',
    plantCode: '1000',
    quantity: '25',
    vendorCodes: [] as string[],
  });

  const [quoteModal, setQuoteModal] = useState<{ rfq: RfqRecord; rfqVendorId: number; vendorName: string } | null>(null);
  const [quotePrice, setQuotePrice] = useState('465');
  const [quoteLeadDays, setQuoteLeadDays] = useState('5');

  const [pirModal, setPirModal] = useState(false);
  const [pirForm, setPirForm] = useState({ vendorCode: '', materialCode: '', plantCode: '1000', netPrice: '100', plannedDeliveryDays: '5' });

  const [srcModal, setSrcModal] = useState(false);
  const [srcForm, setSrcForm] = useState({ materialCode: '', plantCode: '1000', vendorCode: '', isFixed: true, isBlocked: false });

  const [oaModal, setOaModal] = useState(false);
  const [oaForm, setOaForm] = useState({ agreementType: 'CONTRACT' as 'CONTRACT' | 'SCHEDULING_AGREEMENT', vendorCode: '', materialCode: '', plantCode: '1000', targetQty: '500', netPrice: '115' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [prRes, poRes, rfqRes, pirRes, slRes, oaRes, vRes, mRes, entRes] = await Promise.all([
        apiFetch<PurchaseRequisition[]>('/api/procurement/prs'),
        apiFetch<PurchaseOrder[]>('/api/procurement/pos'),
        apiFetch<RfqRecord[]>('/api/procurement/rfqs'),
        apiFetch<PirRecord[]>('/api/procurement/pirs'),
        apiFetch<SourceListRecord[]>('/api/procurement/source-list'),
        apiFetch<AgreementRecord[]>('/api/procurement/agreements'),
        apiFetch<Vendor[]>('/api/enterprise/vendors'),
        apiFetch<Material[]>('/api/materials'),
        apiFetch<{ plants: Plant[]; storageLocations: StorageLocation[]; purchasingGroups: PurchasingGroup[] }>('/api/enterprise/structure'),
      ]);
      setPrs(prRes);
      setPos(poRes);
      setRfqs(rfqRes);
      setPirs(pirRes);
      setSourceList(slRes);
      setAgreements(oaRes);
      setVendors(vRes);
      setMaterials(mRes);
      setPlants(entRes.plants);
      setSlocs(entRes.storageLocations);
      setPgroups(entRes.purchasingGroups);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load procurement data' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tab = ['prs', 'rfqs', 'pos', 'sourcing', 'agreements'].includes(subTab) ? subTab : 'pos';

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiFetch<{ prNumber: string }>('/api/procurement/prs', {
        method: 'POST',
        body: JSON.stringify({
          plantCode: prForm.plantCode,
          purchasingGroupCode: prForm.purchasingGroupCode,
          notes: prForm.notes,
          items: [
            {
              materialCode: prForm.materialCode,
              storageLocationId: Number(prForm.storageLocationId),
              quantity: Number(prForm.quantity),
              estimatedPrice: Number(prForm.estimatedPrice),
            },
          ],
        }),
      });
      setFeedback({ type: 'success', message: `Purchase Requisition ${res.prNumber} created (ME51N).` });
      setPrModal(false);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'PR creation failed' });
    }
  };

  const handleApprovePr = async (id: number, decision: 'APPROVED' | 'REJECTED', prNumber: string) => {
    try {
      await apiFetch(`/api/procurement/prs/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setFeedback({ type: 'success', message: `PR ${prNumber} ${decision.toLowerCase()} (ME54N).` });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'PR approval failed' });
    }
  };

  const handleConvertPr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertPrModal) return;
    try {
      const res = await apiFetch<{ poNumber: string }>(`/api/procurement/prs/${convertPrModal.id}/convert-to-po`, {
        method: 'POST',
        body: JSON.stringify({ vendorCode: convertVendor || undefined }),
      });
      setFeedback({ type: 'success', message: `Auto-created PO ${res.poNumber} from PR ${convertPrModal.pr_number} (ME59N).` });
      setConvertPrModal(null);
      onChangeSubTab('pos');
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Conversion failed' });
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiFetch<{ poNumber: string }>('/api/procurement/pos', {
        method: 'POST',
        body: JSON.stringify({
          vendorCode: poForm.vendorCode,
          purchasingGroupCode: poForm.purchasingGroupCode,
          items: [
            {
              materialCode: poForm.materialCode,
              plantCode: poForm.plantCode,
              storageLocationId: Number(poForm.storageLocationId),
              quantity: Number(poForm.quantity),
              netPrice: Number(poForm.netPrice),
            },
          ],
        }),
      });
      setFeedback({ type: 'success', message: `Purchase Order ${res.poNumber} created (ME21N). Release via ME29N before Goods Receipt.` });
      setPoModal(false);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'PO creation failed' });
    }
  };

  const handleReleasePo = async (id: number, decision: 'RELEASED' | 'REJECTED' | 'CANCELLED', poNumber: string) => {
    try {
      await apiFetch(`/api/procurement/pos/${id}/release`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setFeedback({ type: 'success', message: `PO ${poNumber} ${decision.toLowerCase()} (ME29N).` });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'PO action failed' });
    }
  };

  const handleCreateRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ rfqNumber: string }>('/api/procurement/rfqs', {
        method: 'POST',
        body: JSON.stringify({
          prId: rfqForm.prId ? Number(rfqForm.prId) : null,
          purchasingGroupCode: rfqForm.purchasingGroupCode,
          vendorCodes: rfqForm.vendorCodes,
          items: [{ materialCode: rfqForm.materialCode, plantCode: rfqForm.plantCode, quantity: Number(rfqForm.quantity) }],
        }),
      });
      setFeedback({ type: 'success', message: `RFQ ${res.rfqNumber} issued to ${rfqForm.vendorCodes.length} vendors (ME41).` });
      setRfqModal(false);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'RFQ creation failed' });
    }
  };

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteModal) return;
    try {
      const item = quoteModal.rfq.items[0];
      await apiFetch(`/api/procurement/rfqs/${quoteModal.rfq.id}/quotations`, {
        method: 'POST',
        body: JSON.stringify({
          rfqVendorId: quoteModal.rfqVendorId,
          lines: [{ rfqItemId: item.id, quotedPrice: Number(quotePrice), leadTimeDays: Number(quoteLeadDays) }],
        }),
      });
      setFeedback({ type: 'success', message: `Quotation saved for ${quoteModal.vendorName} (ME47).` });
      setQuoteModal(null);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Quotation save failed' });
    }
  };

  const handleAwardRfq = async (rfqId: number, rfqVendorId: number, rfqNumber: string) => {
    try {
      const res = await apiFetch<{ poNumber: string }>(`/api/procurement/rfqs/${rfqId}/award`, {
        method: 'POST',
        body: JSON.stringify({ rfqVendorId }),
      });
      setFeedback({ type: 'success', message: `RFQ ${rfqNumber} awarded! Created PO ${res.poNumber} (ME49).` });
      onChangeSubTab('pos');
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Award failed' });
    }
  };

  const prCols: ColumnDef<PurchaseRequisition>[] = [
    {
      key: 'pr_number',
      label: 'PR Number',
      render: (r) => (
        <button type="button" onClick={() => onOpenDocFlow(r.pr_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
          {r.pr_number}
        </button>
      ),
    },
    { key: 'doc_date', label: 'Date', render: (r) => <span className="font-mono">{r.doc_date}</span> },
    { key: 'requester_name', label: 'Requester', render: (r) => r.requester_name },
    {
      key: 'items',
      label: 'Materials',
      sortable: false,
      render: (r) =>
        r.items.map((it) => `${it.material_code} (${formatNumber(it.quantity)} ${it.uom})`).join(', '),
    },
    { key: 'plant_code', label: 'Plant', render: (r) => <span className="font-mono">{r.plant_code}</span> },
    { key: 'status', label: 'Status', render: (r) => <StatusTag status={r.status} /> },
    {
      key: 'actions',
      label: 'Workflow Actions',
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {r.status === 'PENDING_APPROVAL' && (
            <>
              <button
                type="button"
                onClick={() => handleApprovePr(r.id, 'APPROVED', r.pr_number)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-white bg-emerald-700 rounded hover:bg-emerald-800"
              >
                <Check className="w-3 h-3" /> Approve
              </button>
              <button
                type="button"
                onClick={() => handleApprovePr(r.id, 'REJECTED', r.pr_number)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-red-300 text-red-700 rounded hover:bg-red-50"
              >
                <XCircle className="w-3 h-3" /> Reject
              </button>
            </>
          )}
          {r.status === 'APPROVED' && (
            <button
              type="button"
              onClick={() => {
                setConvertPrModal(r);
                setConvertVendor(vendors[0]?.code || '');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <ArrowRightCircle className="w-3 h-3" /> Auto-PO (ME59N)
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadPurchaseReqPdf(r)}
            title={`Download ${r.pr_number} PDF`}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
          >
            <FileDown className="w-3 h-3" /> PDF
          </button>
        </div>
      ),
    },
  ];

  const poCols: ColumnDef<PurchaseOrder>[] = [
    {
      key: 'po_number',
      label: 'PO Number',
      render: (r) => (
        <button type="button" onClick={() => onOpenDocFlow(r.po_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
          {r.po_number}
        </button>
      ),
    },
    { key: 'doc_date', label: 'Date', render: (r) => <span className="font-mono">{r.doc_date}</span> },
    { key: 'vendor_name', label: 'Vendor', render: (r) => <span><span className="font-mono text-xs text-slate-500">{r.vendor_code}</span> · {r.vendor_name}</span> },
    {
      key: 'items',
      label: 'Items / GR Progress',
      sortable: false,
      render: (r) =>
        r.items.map((it) => `${it.material_code}: ${it.received_qty}/${it.quantity} ${it.uom}`).join(' | '),
    },
    { key: 'total_gross_value', label: 'Gross Total', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(r.total_gross_value)}</span> },
    { key: 'release_status', label: 'Release', render: (r) => <StatusTag status={r.release_status} /> },
    { key: 'status', label: 'Lifecycle', render: (r) => <StatusTag status={r.status} /> },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {r.release_status === 'PENDING_RELEASE' && (
            <button
              type="button"
              onClick={() => handleReleasePo(r.id, 'RELEASED', r.po_number)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Check className="w-3 h-3" /> Release (ME29N)
            </button>
          )}
          {r.status === 'OPEN' && r.release_status !== 'CANCELLED' && (
            <button
              type="button"
              onClick={() => handleReleasePo(r.id, 'CANCELLED', r.po_number)}
              className="px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadPurchaseOrderPdf(r)}
            title={`Download ${r.po_number} PDF`}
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
          <h1 className="text-xl font-semibold text-slate-900">Procurement Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Purchase Requisitions (ME51N), RFQs (ME41/ME49), PIR &amp; Source Lists (ME11/ME01), Contracts (ME31K) &amp; Purchase Orders (ME21N/ME29N)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'prs', label: 'Requisitions (ME51N)' },
            { id: 'rfqs', label: 'RFQ & Compare (ME49)' },
            { id: 'pos', label: 'Purchase Orders (ME21N)' },
            { id: 'sourcing', label: 'PIR & Source List (ME11)' },
            { id: 'agreements', label: 'Contracts (ME31K)' },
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

      {/* Tab: Purchase Requisitions */}
      {tab === 'prs' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setPrForm({
                  plantCode: plants[0]?.code || '1000',
                  purchasingGroupCode: pgroups[0]?.code || '001',
                  notes: '',
                  materialCode: materials[0]?.code || '',
                  storageLocationId: String(slocs[0]?.id || 1),
                  quantity: '50',
                  estimatedPrice: String(materials[0]?.moving_avg_price || 100),
                });
                setPrModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" /> Create PR (ME51N)
            </button>
          </div>
          <DataTable
            data={prs}
            columns={prCols}
            loading={loading}
            searchPlaceholder="Filter PR number, requester, or status..."
            searchableText={(r) => `${r.pr_number} ${r.requester_name} ${r.status} ${r.notes}`}
          />
        </div>
      )}

      {/* Tab: Purchase Orders */}
      {tab === 'pos' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const mat = materials[0];
                setPoForm({
                  vendorCode: vendors.find((v) => v.is_blocked === 0)?.code || '',
                  purchasingGroupCode: pgroups[0]?.code || '001',
                  materialCode: mat?.code || '',
                  plantCode: plants[0]?.code || '1000',
                  storageLocationId: String(slocs[0]?.id || 1),
                  quantity: '50',
                  netPrice: String(mat?.moving_avg_price || 100),
                });
                setPoModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" /> Create Purchase Order (ME21N)
            </button>
          </div>
          <DataTable
            data={pos}
            columns={poCols}
            loading={loading}
            searchPlaceholder="Filter PO number, vendor, or status..."
            searchableText={(r) => `${r.po_number} ${r.vendor_code} ${r.vendor_name} ${r.status} ${r.release_status}`}
          />
        </div>
      )}

      {/* Tab: RFQ & Quotation Comparison (ME41 / ME47 / ME49) */}
      {tab === 'rfqs' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setRfqForm({
                  prId: '',
                  purchasingGroupCode: pgroups[0]?.code || '001',
                  materialCode: materials[0]?.code || '',
                  plantCode: plants[0]?.code || '1000',
                  quantity: '25',
                  vendorCodes: vendors.slice(0, 2).map((v) => v.code),
                });
                setRfqModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" /> Create RFQ (ME41)
            </button>
          </div>

          <div className="space-y-4">
            {rfqs.map((rfq) => (
              <div key={rfq.id} className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenDocFlow(rfq.rfq_number)}
                      className="font-mono text-sm font-semibold text-[#0070F2] hover:underline"
                    >
                      {rfq.rfq_number}
                    </button>
                    <StatusTag status={rfq.status} />
                    <span className="text-xs text-slate-600">
                      {rfq.items.map((i) => `${i.material_code} (${i.quantity} ${i.uom})`).join(', ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs text-slate-500 font-mono">Deadline: {rfq.deadline_date}</span>
                    <button
                      type="button"
                      onClick={() => downloadRfqPdf(rfq)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                    >
                      <FileDown className="w-3 h-3" /> PDF
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {rfq.vendors.map((rv, idx) => {
                    const q = rv.quotations[0];
                    return (
                      <div key={rv.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-900">Rank #{idx + 1}</span>
                            <span className="font-medium text-slate-900">{rv.vendor_name}</span>
                            <span className="font-mono text-slate-500">({rv.vendor_code})</span>
                            <StatusTag status={rv.quotation_status} />
                          </div>
                          {q ? (
                            <div className="mt-1 text-slate-600 font-mono">
                              Quoted Unit Price: {formatCurrency(q.quoted_price)} · Total: {formatCurrency(rv.total_quoted_value)} · Lead Time: {q.lead_time_days}d
                            </div>
                          ) : (
                            <div className="mt-1 text-slate-400">Awaiting vendor quotation entry (ME47)</div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {rfq.status !== 'AWARDED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setQuoteModal({ rfq, rfqVendorId: rv.id, vendorName: rv.vendor_name });
                                setQuotePrice(String(q?.quoted_price || rfq.items[0]?.target_price || 100));
                                setQuoteLeadDays(String(q?.lead_time_days || 7));
                              }}
                              className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                            >
                              {q ? 'Update Quote (ME47)' : 'Enter Quote (ME47)'}
                            </button>
                          )}
                          {rfq.status !== 'AWARDED' && rv.quotation_status === 'SUBMITTED' && (
                            <button
                              type="button"
                              onClick={() => handleAwardRfq(rfq.id, rv.id, rfq.rfq_number)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-white bg-emerald-700 rounded hover:bg-emerald-800"
                            >
                              <Award className="w-3.5 h-3.5" /> Award &amp; Create PO (ME49)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab: PIR & Source List */}
      {tab === 'sourcing' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Purchase Info Records (ME11)</h2>
                <p className="text-xs text-slate-500">Contracted vendor-material net prices</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPirForm({
                    vendorCode: vendors[0]?.code || '',
                    materialCode: materials[0]?.code || '',
                    plantCode: plants[0]?.code || '1000',
                    netPrice: String(materials[0]?.moving_avg_price || 100),
                    plannedDeliveryDays: '5',
                  });
                  setPirModal(true);
                }}
                className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
              >
                + Maintain PIR
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {pirs.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">{p.pir_number} · {p.material_code}</div>
                    <div className="text-slate-500">{p.vendor_name} · Plant {p.plant_code} · {p.planned_delivery_days}d lead</div>
                  </div>
                  <div className="font-mono font-semibold text-slate-900">{formatCurrency(p.net_price)}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Source List (ME01)</h2>
                <p className="text-xs text-slate-500">Approved, fixed, and blocked supply sources</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSrcForm({
                    materialCode: materials[0]?.code || '',
                    plantCode: plants[0]?.code || '1000',
                    vendorCode: vendors[0]?.code || '',
                    isFixed: true,
                    isBlocked: false,
                  });
                  setSrcModal(true);
                }}
                className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
              >
                + Add Source
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {sourceList.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">{s.material_code} · Plant {s.plant_code}</div>
                    <div className="text-slate-500">{s.vendor_name} ({s.vendor_code}) · {s.valid_from} to {s.valid_to}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.is_fixed === 1 && <StatusTag status="ACTIVE" />}
                    {s.is_blocked === 1 && <StatusTag status="BLOCKED" />}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Outline Agreements */}
      {tab === 'agreements' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setOaForm({
                  agreementType: 'CONTRACT',
                  vendorCode: vendors[0]?.code || '',
                  materialCode: materials[0]?.code || '',
                  plantCode: plants[0]?.code || '1000',
                  targetQty: '500',
                  netPrice: String(materials[0]?.moving_avg_price || 100),
                });
                setOaModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" /> Create Contract / Scheduling Agreement (ME31K/L)
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {agreements.map((oa) => (
              <div key={oa.id} className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900">{oa.agreement_number}</span>
                  <div className="flex items-center gap-2">
                    <StatusTag status={oa.status} />
                    <button
                      type="button"
                      onClick={() => downloadOutlineAgreementPdf(oa)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                    >
                      <FileDown className="w-3 h-3" /> PDF
                    </button>
                  </div>
                </div>
                <div className="text-xs text-slate-600">
                  {oa.agreement_type.replace('_', ' ')} · {oa.vendor_name} ({oa.vendor_code})
                </div>
                <div className="text-xs font-mono text-slate-500">
                  Valid: {oa.valid_from} – {oa.valid_to}
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono">
                  <span>Target: {formatCurrency(oa.target_value)}</span>
                  <span className="font-semibold text-slate-900">Released: {formatCurrency(oa.released_value)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PR Create Modal */}
      {prModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleCreatePr} className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Create Purchase Requisition (ME51N)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select
                value={prForm.materialCode}
                onChange={(e) => {
                  const m = materials.find((x) => x.code === e.target.value);
                  setPrForm({ ...prForm, materialCode: e.target.value, estimatedPrice: String(m?.moving_avg_price || 100) });
                }}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                {materials.filter((m) => m.is_blocked === 0).map((m) => (
                  <option key={m.code} value={m.code}>{m.code} — {m.description}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plant</label>
                <select
                  value={prForm.plantCode}
                  onChange={(e) => {
                    const pc = e.target.value;
                    const sl = slocs.find((s) => s.plant_code === pc);
                    setPrForm({ ...prForm, plantCode: pc, storageLocationId: String(sl?.id || '') });
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {plants.map((p) => (
                    <option key={p.code} value={p.code}>{p.code} — {p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Storage Location</label>
                <select
                  value={prForm.storageLocationId}
                  onChange={(e) => setPrForm({ ...prForm, storageLocationId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {slocs.filter((s) => s.plant_code === prForm.plantCode).map((s) => (
                    <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={prForm.quantity}
                  onChange={(e) => setPrForm({ ...prForm, quantity: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Estimated Valuation ($)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={prForm.estimatedPrice}
                  onChange={(e) => setPrForm({ ...prForm, estimatedPrice: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Notes / Justification</label>
              <input
                value={prForm.notes}
                onChange={(e) => setPrForm({ ...prForm, notes: e.target.value })}
                placeholder="Production line replenishment"
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPrModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Submit PR</button>
            </div>
          </form>
        </div>
      )}

      {/* Auto-Convert PR -> PO Modal */}
      {convertPrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleConvertPr} className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Automatic PO Creation from {convertPrModal.pr_number} (ME59N)</h3>
            <p className="text-xs text-slate-600">Select vendor (or use fixed Source List vendor if configured).</p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
              <select
                value={convertVendor}
                onChange={(e) => setConvertVendor(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                {vendors.filter((v) => v.is_blocked === 0).map((v) => (
                  <option key={v.code} value={v.code}>{v.code} — {v.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConvertPrModal(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Generate PO</button>
            </div>
          </form>
        </div>
      )}

      {/* Create PO Modal */}
      {poModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleCreatePo} className="bg-white border border-slate-200 rounded-md w-full max-w-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Create Purchase Order (ME21N)</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
                <select
                  value={poForm.vendorCode}
                  onChange={(e) => setPoForm({ ...poForm, vendorCode: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {vendors.map((v) => (
                    <option key={v.code} value={v.code}>{v.code} — {v.name} {v.is_blocked ? '(BLOCKED)' : ''}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Purchasing Group</label>
                <select
                  value={poForm.purchasingGroupCode}
                  onChange={(e) => setPoForm({ ...poForm, purchasingGroupCode: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {pgroups.map((g) => (
                    <option key={g.code} value={g.code}>{g.code} — {g.name}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
                <select
                  value={poForm.materialCode}
                  onChange={(e) => {
                    const m = materials.find((x) => x.code === e.target.value);
                    setPoForm({ ...poForm, materialCode: e.target.value, netPrice: String(m?.moving_avg_price || 100) });
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {materials.map((m) => (
                    <option key={m.code} value={m.code}>{m.code} — {m.description} {m.is_blocked ? '(BLOCKED)' : ''}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plant</label>
                <select
                  value={poForm.plantCode}
                  onChange={(e) => {
                    const pc = e.target.value;
                    const sl = slocs.find((s) => s.plant_code === pc);
                    setPoForm({ ...poForm, plantCode: pc, storageLocationId: String(sl?.id || '') });
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {plants.map((p) => (
                    <option key={p.code} value={p.code}>{p.code} — {p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Storage Location</label>
                <select
                  value={poForm.storageLocationId}
                  onChange={(e) => setPoForm({ ...poForm, storageLocationId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {slocs.filter((s) => s.plant_code === poForm.plantCode).map((s) => (
                    <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Order Quantity</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={poForm.quantity}
                  onChange={(e) => setPoForm({ ...poForm, quantity: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Net Unit Price ($)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={poForm.netPrice}
                  onChange={(e) => setPoForm({ ...poForm, netPrice: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPoModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Create PO</button>
            </div>
          </form>
        </div>
      )}

      {/* Create RFQ Modal */}
      {rfqModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleCreateRfq} className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Create Request for Quotation (ME41)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select
                value={rfqForm.materialCode}
                onChange={(e) => setRfqForm({ ...rfqForm, materialCode: e.target.value })}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                {materials.map((m) => (
                  <option key={m.code} value={m.code}>{m.code} — {m.description}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
              <input
                type="number"
                required
                value={rfqForm.quantity}
                onChange={(e) => setRfqForm({ ...rfqForm, quantity: e.target.value })}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invite Vendors</label>
              <div className="space-y-1 max-h-32 overflow-y-auto border border-slate-200 rounded p-2 text-xs">
                {vendors.filter((v) => v.is_blocked === 0).map((v) => (
                  <label key={v.code} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={rfqForm.vendorCodes.includes(v.code)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...rfqForm.vendorCodes, v.code]
                          : rfqForm.vendorCodes.filter((c) => c !== v.code);
                        setRfqForm({ ...rfqForm, vendorCodes: next });
                      }}
                    />
                    <span>{v.code} — {v.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRfqModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Issue RFQ</button>
            </div>
          </form>
        </div>
      )}

      {/* Enter Vendor Quotation Modal */}
      {quoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleSubmitQuote} className="bg-white border border-slate-200 rounded-md w-full max-w-sm p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Enter Quotation — {quoteModal.vendorName} (ME47)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quoted Unit Price ($)</label>
              <input
                type="number"
                step="0.01"
                required
                value={quotePrice}
                onChange={(e) => setQuotePrice(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Lead Time (Days)</label>
              <input
                type="number"
                required
                value={quoteLeadDays}
                onChange={(e) => setQuoteLeadDays(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQuoteModal(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save Quote</button>
            </div>
          </form>
        </div>
      )}

      {/* PIR Modal */}
      {pirModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/procurement/pirs', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...pirForm,
                    netPrice: Number(pirForm.netPrice),
                    plannedDeliveryDays: Number(pirForm.plannedDeliveryDays),
                  }),
                });
                setFeedback({ type: 'success', message: 'Purchase Info Record saved (ME11).' });
                setPirModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Save failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Maintain Purchase Info Record (ME11)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
              <select value={pirForm.vendorCode} onChange={(e) => setPirForm({ ...pirForm, vendorCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {vendors.map((v) => <option key={v.code} value={v.code}>{v.code} — {v.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select value={pirForm.materialCode} onChange={(e) => setPirForm({ ...pirForm, materialCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {materials.map((m) => <option key={m.code} value={m.code}>{m.code} — {m.description}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Net Price ($)</label>
                <input type="number" step="0.01" required value={pirForm.netPrice} onChange={(e) => setPirForm({ ...pirForm, netPrice: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Days</label>
                <input type="number" required value={pirForm.plannedDeliveryDays} onChange={(e) => setPirForm({ ...pirForm, plannedDeliveryDays: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPirModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save PIR</button>
            </div>
          </form>
        </div>
      )}

      {/* Source List Modal */}
      {srcModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/procurement/source-list', { method: 'POST', body: JSON.stringify(srcForm) });
                setFeedback({ type: 'success', message: 'Source List entry created (ME01).' });
                setSrcModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Save failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Create Source List Entry (ME01)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select value={srcForm.materialCode} onChange={(e) => setSrcForm({ ...srcForm, materialCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {materials.map((m) => <option key={m.code} value={m.code}>{m.code} — {m.description}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
              <select value={srcForm.vendorCode} onChange={(e) => setSrcForm({ ...srcForm, vendorCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {vendors.map((v) => <option key={v.code} value={v.code}>{v.code} — {v.name}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={srcForm.isFixed} onChange={(e) => setSrcForm({ ...srcForm, isFixed: e.target.checked })} />
                Fixed Vendor
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={srcForm.isBlocked} onChange={(e) => setSrcForm({ ...srcForm, isBlocked: e.target.checked })} />
                Blocked Source
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSrcModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save Source</button>
            </div>
          </form>
        </div>
      )}

      {/* Outline Agreement Modal */}
      {oaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiFetch<{ agreementNumber: string }>('/api/procurement/agreements', {
                  method: 'POST',
                  body: JSON.stringify({
                    agreementType: oaForm.agreementType,
                    vendorCode: oaForm.vendorCode,
                    items: [{ materialCode: oaForm.materialCode, plantCode: oaForm.plantCode, targetQty: Number(oaForm.targetQty), netPrice: Number(oaForm.netPrice) }],
                  }),
                });
                setFeedback({ type: 'success', message: `Outline Agreement ${res.agreementNumber} created.` });
                setOaModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Save failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Create Outline Agreement (ME31K / ME31L)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Agreement Type</label>
              <select value={oaForm.agreementType} onChange={(e) => setOaForm({ ...oaForm, agreementType: e.target.value as 'CONTRACT' | 'SCHEDULING_AGREEMENT' })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                <option value="CONTRACT">Quantity / Value Contract (ME31K)</option>
                <option value="SCHEDULING_AGREEMENT">Scheduling Agreement (ME31L)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
              <select value={oaForm.vendorCode} onChange={(e) => setOaForm({ ...oaForm, vendorCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {vendors.map((v) => <option key={v.code} value={v.code}>{v.code} — {v.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select value={oaForm.materialCode} onChange={(e) => setOaForm({ ...oaForm, materialCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {materials.map((m) => <option key={m.code} value={m.code}>{m.code} — {m.description}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Qty</label>
                <input type="number" required value={oaForm.targetQty} onChange={(e) => setOaForm({ ...oaForm, targetQty: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contract Net Price ($)</label>
                <input type="number" step="0.01" required value={oaForm.netPrice} onChange={(e) => setOaForm({ ...oaForm, netPrice: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOaModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Create Agreement</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
