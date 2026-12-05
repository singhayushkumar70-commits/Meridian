import React, { useEffect, useState, useCallback } from 'react';
import { PackageCheck, RotateCcw, Plus, ClipboardCheck, FileDown } from 'lucide-react';
import { apiFetch, formatCurrency, formatNumber } from '../lib/api';
import { downloadMaterialDocPdf, downloadPhysicalInvPdf } from '../lib/pdfExport';
import type { PurchaseOrder, Material, Plant, StorageLocation } from '../types/erp';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

interface MaterialDoc {
  id: number;
  mat_doc_number: string;
  doc_year: number;
  posting_date: string;
  movement_type: string;
  po_number?: string;
  reference_doc: string;
  is_reversed: number;
  header_text: string;
  items: Array<{
    id: number;
    material_code: string;
    material_description: string;
    plant_code: string;
    sloc_code: string;
    dest_sloc_code?: string;
    batch_number: string;
    quantity: number;
    uom: string;
    amount: number;
    debit_credit: string;
  }>;
}

interface Reservation {
  id: number;
  reservation_number: string;
  material_code: string;
  material_description: string;
  base_uom: string;
  plant_code: string;
  sloc_code: string;
  cost_center: string;
  quantity: number;
  issued_qty: number;
  required_date: string;
  movement_type: string;
  status: string;
}

interface PhysicalInvDoc {
  id: number;
  pi_doc_number: string;
  plant_code: string;
  plant_name: string;
  sloc_code: string;
  count_date: string;
  is_cycle_count: number;
  status: 'CREATED' | 'COUNTED' | 'POSTED';
  items: Array<{
    id: number;
    item_no: number;
    material_code: string;
    material_description: string;
    book_qty: number;
    counted_qty: number | null;
    variance_qty: number;
    variance_value: number;
  }>;
}

interface BatchRecord {
  id: number;
  batch_number: string;
  material_code: string;
  material_description: string;
  plant_code: string;
  sloc_code: string;
  quantity: number;
  manufacture_date?: string;
  expiry_date?: string;
}

export function InventoryManagementPage({
  subTab,
  onChangeSubTab,
  onOpenDocFlow,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [slocs, setSlocs] = useState<StorageLocation[]>([]);
  const [matDocs, setMatDocs] = useState<MaterialDoc[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [piDocs, setPiDocs] = useState<PhysicalInvDoc[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // MIGO State
  const [movementType, setMovementType] = useState<'101' | '122' | '201' | '261' | '301' | '311' | '561'>('101');
  const [selectedPoId, setSelectedPoId] = useState<string>('');
  const [selectedPoItemId, setSelectedPoItemId] = useState<string>('');
  const [migoMaterial, setMigoMaterial] = useState('');
  const [migoPlant, setMigoPlant] = useState('1000');
  const [migoSloc, setMigoSloc] = useState('1');
  const [migoDestPlant, setMigoDestPlant] = useState('2000');
  const [migoDestSloc, setMigoDestSloc] = useState('4');
  const [migoQty, setMigoQty] = useState('10');
  const [migoBatch, setMigoBatch] = useState('');
  const [migoHeaderText, setMigoHeaderText] = useState('');

  // Modals
  const [resModal, setResModal] = useState(false);
  const [resForm, setResForm] = useState({ materialCode: '', plantCode: '1000', storageLocationId: '1', costCenter: 'CC-ASM-10', quantity: '15' });

  const [piModal, setPiModal] = useState(false);
  const [piForm, setPiForm] = useState({ plantCode: '1000', storageLocationId: '1', isCycleCount: true });
  const [countModal, setCountModal] = useState<PhysicalInvDoc | null>(null);
  const [countInputs, setCountInputs] = useState<Record<number, string>>({});

  const [batchModal, setBatchModal] = useState(false);
  const [batchForm, setBatchForm] = useState({ batchNumber: '', materialCode: '', plantCode: '1000', storageLocationId: '1', manufactureDate: '2026-12-01', expiryDate: '2029-12-01' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [poRes, matRes, entRes, mdRes, rRes, piRes, bRes] = await Promise.all([
        apiFetch<PurchaseOrder[]>('/api/procurement/pos'),
        apiFetch<Material[]>('/api/materials'),
        apiFetch<{ plants: Plant[]; storageLocations: StorageLocation[] }>('/api/enterprise/structure'),
        apiFetch<MaterialDoc[]>('/api/inventory/material-docs'),
        apiFetch<Reservation[]>('/api/inventory/reservations'),
        apiFetch<PhysicalInvDoc[]>('/api/inventory/physical-inventory'),
        apiFetch<BatchRecord[]>('/api/inventory/batches'),
      ]);
      setPos(poRes);
      setMaterials(matRes);
      setPlants(entRes.plants);
      setSlocs(entRes.storageLocations);
      setMatDocs(mdRes);
      setReservations(rRes);
      setPiDocs(piRes);
      setBatches(bRes);

      const openPo = poRes.find((p) => p.release_status === 'RELEASED' && p.status !== 'CANCELLED' && p.items.some((i) => i.received_qty < i.quantity));
      if (openPo && !selectedPoId) {
        setSelectedPoId(String(openPo.id));
        const openItem = openPo.items.find((i) => i.received_qty < i.quantity) || openPo.items[0];
        if (openItem) {
          setSelectedPoItemId(String(openItem.id));
          setMigoMaterial(openItem.material_code);
          setMigoPlant(openItem.plant_code);
          setMigoSloc(String(openItem.storage_location_id));
          setMigoQty(String(Math.max(1, openItem.quantity - openItem.received_qty)));
        }
      } else if (matRes[0] && !migoMaterial) {
        setMigoMaterial(matRes[0].code);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load inventory data' });
    } finally {
      setLoading(false);
    }
  }, [selectedPoId, migoMaterial]);

  useEffect(() => {
    load();
  }, [load]);

  const tab = ['migo', 'docs', 'reservations', 'physical', 'batches'].includes(subTab) ? subTab : 'migo';

  const selectedPo = pos.find((p) => String(p.id) === selectedPoId);

  const handleSelectPo = (poIdStr: string) => {
    setSelectedPoId(poIdStr);
    const po = pos.find((p) => String(p.id) === poIdStr);
    if (po && po.items.length > 0) {
      const it = po.items.find((i) => i.received_qty < i.quantity) || po.items[0];
      setSelectedPoItemId(String(it.id));
      setMigoMaterial(it.material_code);
      setMigoPlant(it.plant_code);
      setMigoSloc(String(it.storage_location_id));
      const remaining = movementType === '122' ? it.received_qty : it.quantity - it.received_qty;
      setMigoQty(String(Math.max(1, remaining)));
    }
  };

  const handlePostMigo = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const payload = {
        movementType,
        poId: movementType === '101' || movementType === '122' ? Number(selectedPoId) : null,
        headerText: migoHeaderText || `MIGO ${movementType}`,
        items: [
          {
            poItemId: movementType === '101' || movementType === '122' ? Number(selectedPoItemId) : undefined,
            materialCode: migoMaterial,
            plantCode: migoPlant,
            storageLocationId: Number(migoSloc),
            destPlantCode: movementType === '301' ? migoDestPlant : movementType === '311' ? migoPlant : undefined,
            destStorageLocationId: movementType === '301' || movementType === '311' ? Number(migoDestSloc) : undefined,
            quantity: Number(migoQty),
            batchNumber: migoBatch,
          },
        ],
      };

      const res = await apiFetch<{ matDocNumber: string; accDocNumber: string | null }>('/api/inventory/migo', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback({
        type: 'success',
        message: `Posted Material Doc ${res.matDocNumber} (Mvt ${movementType})${
          res.accDocNumber ? ` & Accounting Doc ${res.accDocNumber}` : ''
        }. Inventory & GL updated.`,
      });
      setMigoBatch('');
      setMigoHeaderText('');
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'MIGO posting failed' });
    }
  };

  const handleReverseMatDoc = async (doc: MaterialDoc) => {
    try {
      const res = await apiFetch<{ revNumber: string; accDocNumber: string }>(`/api/inventory/material-docs/${doc.id}/reverse`, {
        method: 'POST',
      });
      setFeedback({
        type: 'success',
        message: `Reversed ${doc.mat_doc_number} via ${res.revNumber} (102) & Accounting Reversal ${res.accDocNumber}.`,
      });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Reversal failed' });
    }
  };

  const docCols: ColumnDef<MaterialDoc>[] = [
    {
      key: 'mat_doc_number',
      label: 'Material Doc',
      render: (r) => (
        <button type="button" onClick={() => onOpenDocFlow(r.mat_doc_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
          {r.mat_doc_number}
        </button>
      ),
    },
    { key: 'posting_date', label: 'Posting Date', render: (r) => <span className="font-mono">{r.posting_date}</span> },
    { key: 'movement_type', label: 'Mvt', render: (r) => <span className="font-mono font-semibold">{r.movement_type}</span> },
    { key: 'reference_doc', label: 'Reference', render: (r) => <span className="font-mono">{r.po_number || r.reference_doc}</span> },
    {
      key: 'items',
      label: 'Line Items',
      sortable: false,
      render: (r) => r.items.map((it) => `${it.material_code} (${formatNumber(it.quantity)} ${it.uom})`).join(', '),
    },
    {
      key: 'is_reversed',
      label: 'Status',
      render: (r) => <StatusTag status={r.is_reversed === 1 ? 'REVERSED' : 'POSTED'} />,
    },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => downloadMaterialDocPdf(r)}
            title={`Download ${r.mat_doc_number} PDF`}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
          >
            <FileDown className="w-3 h-3" /> PDF
          </button>
          {r.movement_type === '101' && r.is_reversed === 0 && (
            <button
              type="button"
              onClick={() => handleReverseMatDoc(r)}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-red-300 text-red-700 rounded hover:bg-red-50"
            >
              <RotateCcw className="w-3 h-3" /> Reverse (MBST)
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Inventory Management &amp; Warehouse</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Goods Movements (MIGO: 101/102/122/201/261/301/311/561), Reversals (MBST), Reservations (MB21), Physical Inventory (MI01/MI04/MI07) &amp; Batches
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'migo', label: 'MIGO Movements' },
            { id: 'docs', label: 'Material Docs (MB03)' },
            { id: 'reservations', label: 'Reservations (MB21)' },
            { id: 'physical', label: 'Physical Inv (MI01)' },
            { id: 'batches', label: 'Batches (MSC1N)' },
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

      {/* MIGO Form */}
      {tab === 'migo' && (
        <form onSubmit={handlePostMigo} className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">MIGO — Goods Movement Posting</h2>
              <p className="text-xs text-slate-500">Real-time inventory stock, moving average valuation, and GL postings</p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-700">Movement Type</label>
              <select
                value={movementType}
                onChange={(e) => setMovementType(e.target.value as typeof movementType)}
                className="px-3 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded bg-slate-50"
              >
                <option value="101">101 — Goods Receipt for Purchase Order</option>
                <option value="122">122 — Return Delivery to Vendor</option>
                <option value="201">201 — Goods Issue for Cost Center</option>
                <option value="261">261 — Goods Issue for Production Order</option>
                <option value="301">301 — Transfer Posting Plant-to-Plant</option>
                <option value="311">311 — Transfer Posting SLoc-to-SLoc</option>
                <option value="561">561 — Initial Stock Balance Entry</option>
              </select>
            </div>
          </div>

          {(movementType === '101' || movementType === '122') && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Released Purchase Order</label>
                <select
                  value={selectedPoId}
                  onChange={(e) => handleSelectPo(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded bg-white"
                >
                  <option value="">-- Select Released PO --</option>
                  {pos
                    .filter((p) => p.release_status === 'RELEASED' && p.status !== 'CANCELLED')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.po_number} — {p.vendor_name} ({p.status})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">PO Line Item</label>
                <select
                  value={selectedPoItemId}
                  onChange={(e) => {
                    const it = selectedPo?.items.find((x) => String(x.id) === e.target.value);
                    setSelectedPoItemId(e.target.value);
                    if (it) {
                      setMigoMaterial(it.material_code);
                      setMigoPlant(it.plant_code);
                      setMigoSloc(String(it.storage_location_id));
                    }
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded bg-white"
                >
                  {selectedPo?.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      Item {it.item_no}: {it.material_code} (Ordered {it.quantity}, Received {it.received_qty} {it.uom})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select
                disabled={movementType === '101' || movementType === '122'}
                value={migoMaterial}
                onChange={(e) => setMigoMaterial(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded disabled:bg-slate-100"
              >
                {materials.map((m) => (
                  <option key={m.code} value={m.code}>{m.code} — {m.description}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Source / Receiving Plant</label>
              <select
                value={migoPlant}
                onChange={(e) => {
                  const pc = e.target.value;
                  const sl = slocs.find((s) => s.plant_code === pc);
                  setMigoPlant(pc);
                  setMigoSloc(String(sl?.id || ''));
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
                value={migoSloc}
                onChange={(e) => setMigoSloc(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                {slocs.filter((s) => s.plant_code === migoPlant).map((s) => (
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
                value={migoQty}
                onChange={(e) => setMigoQty(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
              />
            </div>

            {(movementType === '301' || movementType === '311') && (
              <>
                {movementType === '301' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Destination Plant</label>
                    <select
                      value={migoDestPlant}
                      onChange={(e) => {
                        const pc = e.target.value;
                        const sl = slocs.find((s) => s.plant_code === pc);
                        setMigoDestPlant(pc);
                        setMigoDestSloc(String(sl?.id || ''));
                      }}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                    >
                      {plants.map((p) => (
                        <option key={p.code} value={p.code}>{p.code} — {p.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Destination Storage Location</label>
                  <select
                    value={migoDestSloc}
                    onChange={(e) => setMigoDestSloc(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                  >
                    {slocs
                      .filter((s) => s.plant_code === (movementType === '301' ? migoDestPlant : migoPlant))
                      .map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                      ))}
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Batch Number (Optional)</label>
              <input
                value={migoBatch}
                onChange={(e) => setMigoBatch(e.target.value)}
                placeholder="B-2026-010"
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Header Text</label>
              <input
                value={migoHeaderText}
                onChange={(e) => setMigoHeaderText(e.target.value)}
                placeholder="Delivery note / movement reference"
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <PackageCheck className="w-4 h-4" />
              Post Material Document (MIGO)
            </button>
          </div>
        </form>
      )}

      {tab === 'migo' && matDocs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">
              Recent Goods Receipts &amp; Material Documents
            </h3>
            <button
              type="button"
              onClick={() => onChangeSubTab('docs')}
              className="text-xs font-medium text-[#0070F2] hover:underline"
            >
              View All ({matDocs.length})
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {matDocs.slice(0, 6).map((md) => (
              <div key={md.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenDocFlow(md.mat_doc_number)}
                    className="font-mono font-semibold text-[#0070F2] hover:underline"
                  >
                    {md.mat_doc_number}
                  </button>
                  <span className="font-mono text-slate-600">Mvt {md.movement_type}</span>
                  <StatusTag status={md.is_reversed === 1 ? 'REVERSED' : 'POSTED'} />
                  <span className="text-slate-600">
                    {md.items.map((it) => `${it.material_code} (${formatNumber(it.quantity)} ${it.uom})`).join(', ')}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-slate-500">{md.posting_date}</span>
                  <button
                    type="button"
                    onClick={() => downloadMaterialDocPdf(md)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                  >
                    <FileDown className="w-3 h-3" /> PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Material Documents Tab */}
      {tab === 'docs' && (
        <DataTable
          data={matDocs}
          columns={docCols}
          loading={loading}
          searchPlaceholder="Search Material Doc, PO reference, or movement type..."
          searchableText={(r) => `${r.mat_doc_number} ${r.movement_type} ${r.reference_doc} ${r.po_number || ''}`}
        />
      )}

      {/* Reservations Tab */}
      {tab === 'reservations' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setResForm({ materialCode: materials[0]?.code || '', plantCode: plants[0]?.code || '1000', storageLocationId: '1', costCenter: 'CC-ASM-10', quantity: '15' });
                setResModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" /> Create Reservation (MB21)
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-md divide-y divide-slate-100">
            {reservations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No active material reservations.</div>
            ) : (
              reservations.map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">{r.reservation_number}</span>
                      <StatusTag status={r.status} />
                    </div>
                    <div className="mt-1 text-slate-600">
                      {r.material_code} · {r.material_description} · Cost Center {r.cost_center} · Plant {r.plant_code}/{r.sloc_code}
                    </div>
                  </div>
                  <div className="font-mono text-right">
                    <div className="font-semibold text-slate-900">{r.issued_qty} / {r.quantity} {r.base_uom}</div>
                    <div className="text-slate-500">Req: {r.required_date}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Physical Inventory Tab */}
      {tab === 'physical' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setPiForm({ plantCode: plants[0]?.code || '1000', storageLocationId: String(slocs[0]?.id || 1), isCycleCount: true });
                setPiModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <ClipboardCheck className="w-3.5 h-3.5" /> Create PI / Cycle Count Sheet (MI01)
            </button>
          </div>

          <div className="space-y-3">
            {piDocs.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
                No physical inventory documents created yet.
              </div>
            ) : (
              piDocs.map((pi) => (
                <div key={pi.id} className="bg-white border border-slate-200 rounded-md p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-sm font-semibold text-slate-900">{pi.pi_doc_number}</span>
                      <StatusTag status={pi.status} />
                      <span className="text-xs text-slate-500">
                        Plant {pi.plant_code} / SLoc {pi.sloc_code} · {pi.is_cycle_count ? 'Cycle Count' : 'Annual Count'} · {pi.count_date}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadPhysicalInvPdf(pi)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                      >
                        <FileDown className="w-3 h-3" /> PDF
                      </button>
                      {pi.status !== 'POSTED' && (
                        <button
                          type="button"
                          onClick={() => {
                            const init: Record<number, string> = {};
                            pi.items.forEach((i) => {
                              init[i.id] = String(i.counted_qty ?? i.book_qty);
                            });
                            setCountInputs(init);
                            setCountModal(pi);
                          }}
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Enter Counts (MI04)
                        </button>
                      )}
                      {pi.status === 'COUNTED' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await apiFetch<{ matDocNumber: string | null; accDocNumber: string | null }>(
                                `/api/inventory/physical-inventory/${pi.id}/post`,
                                { method: 'POST' }
                              );
                              setFeedback({
                                type: 'success',
                                message: `Posted PI differences for ${pi.pi_doc_number} (MI07)${
                                  res.matDocNumber ? ` · MatDoc ${res.matDocNumber}` : ' (Zero variance)'
                                }.`,
                              });
                              load();
                            } catch (err) {
                              setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Post failed' });
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 rounded hover:bg-emerald-800"
                        >
                          Post Differences (MI07)
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
                    {pi.items.map((it) => (
                      <div key={it.id} className="py-1.5 flex items-center justify-between">
                        <span><span className="font-mono font-medium">{it.material_code}</span> · {it.material_description}</span>
                        <span className="font-mono text-slate-600">
                          Book: {it.book_qty} · Counted: {it.counted_qty ?? '—'} · Var: {it.variance_qty} ({formatCurrency(it.variance_value)})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Batches Tab */}
      {tab === 'batches' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setBatchForm({
                  batchNumber: `B-2026-${Math.floor(100 + Math.random() * 899)}`,
                  materialCode: materials[0]?.code || '',
                  plantCode: plants[0]?.code || '1000',
                  storageLocationId: String(slocs[0]?.id || 1),
                  manufactureDate: '2026-12-01',
                  expiryDate: '2029-12-01',
                });
                setBatchModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" /> Create Batch (MSC1N)
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-md divide-y divide-slate-100">
            {batches.map((b) => (
              <div key={b.id} className="px-4 py-3 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono font-semibold text-slate-900">{b.batch_number}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span>{b.material_code} ({b.material_description})</span>
                </div>
                <div className="font-mono text-slate-600">
                  Plant {b.plant_code}/{b.sloc_code} · Qty: {formatNumber(b.quantity)} · Exp: {b.expiry_date || 'N/A'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reservation Modal */}
      {resModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiFetch<{ reservationNumber: string }>('/api/inventory/reservations', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...resForm,
                    storageLocationId: Number(resForm.storageLocationId),
                    quantity: Number(resForm.quantity),
                  }),
                });
                setFeedback({ type: 'success', message: `Reservation ${res.reservationNumber} created (MB21).` });
                setResModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Create Material Reservation (MB21)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select value={resForm.materialCode} onChange={(e) => setResForm({ ...resForm, materialCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {materials.map((m) => <option key={m.code} value={m.code}>{m.code} — {m.description}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cost Center</label>
                <input required value={resForm.costCenter} onChange={(e) => setResForm({ ...resForm, costCenter: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                <input type="number" required value={resForm.quantity} onChange={(e) => setResForm({ ...resForm, quantity: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setResModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save Reservation</button>
            </div>
          </form>
        </div>
      )}

      {/* PI Create Modal */}
      {piModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiFetch<{ piDocNumber: string }>('/api/inventory/physical-inventory', {
                  method: 'POST',
                  body: JSON.stringify({
                    plantCode: piForm.plantCode,
                    storageLocationId: Number(piForm.storageLocationId),
                    isCycleCount: piForm.isCycleCount,
                  }),
                });
                setFeedback({ type: 'success', message: `PI Document ${res.piDocNumber} created (MI01).` });
                setPiModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Create Physical Inventory Document (MI01)</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plant</label>
                <select
                  value={piForm.plantCode}
                  onChange={(e) => {
                    const pc = e.target.value;
                    const sl = slocs.find((s) => s.plant_code === pc);
                    setPiForm({ ...piForm, plantCode: pc, storageLocationId: String(sl?.id || '') });
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {plants.map((p) => <option key={p.code} value={p.code}>{p.code} — {p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Storage Location</label>
                <select value={piForm.storageLocationId} onChange={(e) => setPiForm({ ...piForm, storageLocationId: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                  {slocs.filter((s) => s.plant_code === piForm.plantCode).map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={piForm.isCycleCount} onChange={(e) => setPiForm({ ...piForm, isCycleCount: e.target.checked })} />
              Cycle Counting Indicator
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPiModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Generate Count Sheet</button>
            </div>
          </form>
        </div>
      )}

      {/* MI04 Count Modal */}
      {countModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch(`/api/inventory/physical-inventory/${countModal.id}/count`, {
                  method: 'POST',
                  body: JSON.stringify({
                    counts: countModal.items.map((i) => ({ itemId: i.id, countedQty: Number(countInputs[i.id] ?? i.book_qty) })),
                  }),
                });
                setFeedback({ type: 'success', message: `Count recorded for ${countModal.pi_doc_number} (MI04).` });
                setCountModal(null);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Count save failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Enter Physical Count — {countModal.pi_doc_number} (MI04)</h3>
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {countModal.items.map((it) => (
                <div key={it.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold">{it.material_code}</div>
                    <div className="text-slate-500">Book Qty: {it.book_qty}</div>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={countInputs[it.id] ?? ''}
                    onChange={(e) => setCountInputs({ ...countInputs, [it.id]: e.target.value })}
                    className="w-28 px-2.5 py-1 border border-slate-300 rounded font-mono text-right"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCountModal(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save Counts</button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Modal */}
      {batchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/inventory/batches', {
                  method: 'POST',
                  body: JSON.stringify({ ...batchForm, storageLocationId: Number(batchForm.storageLocationId) }),
                });
                setFeedback({ type: 'success', message: `Batch ${batchForm.batchNumber} saved (MSC1N).` });
                setBatchModal(false);
                load();
              } catch (err) {
                setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Batch creation failed' });
              }
            }}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Create Batch Master (MSC1N)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Batch Number</label>
              <input required value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select value={batchForm.materialCode} onChange={(e) => setBatchForm({ ...batchForm, materialCode: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded">
                {materials.map((m) => <option key={m.code} value={m.code}>{m.code} — {m.description}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Manufacture Date</label>
                <input type="date" value={batchForm.manufactureDate} onChange={(e) => setBatchForm({ ...batchForm, manufactureDate: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date</label>
                <input type="date" value={batchForm.expiryDate} onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBatchModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">Save Batch</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
