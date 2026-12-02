import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Ban, CheckCircle, Edit3, Layers } from 'lucide-react';
import { apiFetch, formatCurrency, formatNumber } from '../lib/api';
import type { Material, MaterialStockRow, Plant, StorageLocation, PurchasingGroup } from '../types/erp';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

interface MovementRow {
  id: number;
  mat_doc_number: string;
  posting_date: string;
  movement_type: string;
  material_code: string;
  material_description: string;
  plant_code: string;
  sloc_code: string;
  quantity: number;
  uom: string;
  amount: number;
  debit_credit: string;
  po_number?: string;
  is_reversed: number;
}

export function MaterialManagementPage({
  subTab,
  onChangeSubTab,
  onOpenDocFlow,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
  onOpenDocFlow: (docNumber: string) => void;
}) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [stockRows, setStockRows] = useState<MaterialStockRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [slocs, setSlocs] = useState<StorageLocation[]>([]);
  const [pgroups, setPgroups] = useState<PurchasingGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const [matModal, setMatModal] = useState(false);
  const [editingMat, setEditingMat] = useState<Material | null>(null);
  const [matForm, setMatForm] = useState({
    code: '',
    description: '',
    materialType: 'ROH' as Material['material_type'],
    materialGroup: 'METALS',
    baseUom: 'EA',
    valuationClass: '3000',
    priceControl: 'V' as 'V' | 'S',
    standardPrice: '100',
    movingAvgPrice: '100',
    plantCode: '1000',
    storageLocationId: '1',
    purchasingGroupCode: '001',
    reorderPoint: '50',
    safetyStock: '20',
  });

  const [extendModal, setExtendModal] = useState(false);
  const [extendForm, setExtendForm] = useState({
    materialCode: '',
    plantCode: '1000',
    storageLocationId: '1',
    purchasingGroupCode: '001',
    reorderPoint: '25',
    safetyStock: '10',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mats, stk, mvts, ent] = await Promise.all([
        apiFetch<Material[]>('/api/materials'),
        apiFetch<MaterialStockRow[]>('/api/materials/stock-overview'),
        apiFetch<MovementRow[]>('/api/materials/movements'),
        apiFetch<{ plants: Plant[]; storageLocations: StorageLocation[]; purchasingGroups: PurchasingGroup[] }>(
          '/api/enterprise/structure'
        ),
      ]);
      setMaterials(mats);
      setStockRows(stk);
      setMovements(mvts);
      setPlants(ent.plants);
      setSlocs(ent.storageLocations);
      setPgroups(ent.purchasingGroups);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load material data' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreateMat = () => {
    setEditingMat(null);
    const defaultPlant = plants[0]?.code || '1000';
    const defaultSloc = slocs.find((s) => s.plant_code === defaultPlant)?.id || 1;
    setMatForm({
      code: '',
      description: '',
      materialType: 'ROH',
      materialGroup: 'METALS',
      baseUom: 'EA',
      valuationClass: '3000',
      priceControl: 'V',
      standardPrice: '100',
      movingAvgPrice: '100',
      plantCode: defaultPlant,
      storageLocationId: String(defaultSloc),
      purchasingGroupCode: pgroups[0]?.code || '001',
      reorderPoint: '50',
      safetyStock: '20',
    });
    setMatModal(true);
  };

  const openEditMat = (m: Material) => {
    setEditingMat(m);
    setMatForm((prev) => ({
      ...prev,
      code: m.code,
      description: m.description,
      materialType: m.material_type,
      materialGroup: m.material_group,
      baseUom: m.base_uom,
      valuationClass: m.valuation_class,
      priceControl: m.price_control,
      standardPrice: String(m.standard_price),
      movingAvgPrice: String(m.moving_avg_price),
    }));
    setMatModal(true);
  };

  const submitMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingMat) {
        await apiFetch(`/api/materials/${editingMat.code}`, {
          method: 'PATCH',
          body: JSON.stringify({
            description: matForm.description,
            materialGroup: matForm.materialGroup,
            baseUom: matForm.baseUom,
            valuationClass: matForm.valuationClass,
            priceControl: matForm.priceControl,
            standardPrice: Number(matForm.standardPrice),
            movingAvgPrice: Number(matForm.movingAvgPrice),
          }),
        });
        setFeedback({ type: 'success', message: `Material ${editingMat.code} updated (MM02).` });
      } else {
        await apiFetch('/api/materials', {
          method: 'POST',
          body: JSON.stringify({
            ...matForm,
            standardPrice: Number(matForm.standardPrice),
            movingAvgPrice: Number(matForm.movingAvgPrice),
            storageLocationId: Number(matForm.storageLocationId),
            reorderPoint: Number(matForm.reorderPoint),
            safetyStock: Number(matForm.safetyStock),
          }),
        });
        setFeedback({ type: 'success', message: `Material ${matForm.code.toUpperCase()} created (MM01).` });
      }
      setMatModal(false);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Material save failed' });
    }
  };

  const toggleBlockMaterial = async (m: Material) => {
    try {
      await apiFetch(`/api/materials/${m.code}`, {
        method: 'PATCH',
        body: JSON.stringify({ isBlocked: m.is_blocked !== 1 }),
      });
      setFeedback({
        type: 'success',
        message: `Material ${m.code} ${m.is_blocked === 1 ? 'unblocked' : 'blocked'} (MM06).`,
      });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Action failed' });
    }
  };

  const submitExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/materials/extend', {
        method: 'POST',
        body: JSON.stringify({
          materialCode: extendForm.materialCode,
          plantCode: extendForm.plantCode,
          storageLocationId: Number(extendForm.storageLocationId),
          purchasingGroupCode: extendForm.purchasingGroupCode,
          reorderPoint: Number(extendForm.reorderPoint),
          safetyStock: Number(extendForm.safetyStock),
        }),
      });
      setFeedback({ type: 'success', message: `Material extended to Plant ${extendForm.plantCode} (MMSC).` });
      setExtendModal(false);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Extension failed' });
    }
  };

  const matCols: ColumnDef<Material>[] = [
    { key: 'code', label: 'Material', render: (r) => <span className="font-mono font-semibold text-slate-900">{r.code}</span> },
    { key: 'description', label: 'Description', render: (r) => <span className="font-medium text-slate-900">{r.description}</span> },
    { key: 'material_type', label: 'Type', render: (r) => <span className="font-mono">{r.material_type}</span> },
    { key: 'material_group', label: 'Group', render: (r) => <span className="font-mono text-xs">{r.material_group}</span> },
    { key: 'valuation_class', label: 'Val. Class', render: (r) => <span className="font-mono">{r.valuation_class} ({r.price_control})</span> },
    { key: 'moving_avg_price', label: 'MAP / Std Price', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(r.price_control === 'S' ? r.standard_price : r.moving_avg_price)}</span> },
    { key: 'total_unrestricted', label: 'Unrest. Stock', align: 'right', render: (r) => <span className="font-mono">{formatNumber(r.total_unrestricted)} {r.base_uom}</span> },
    { key: 'total_value', label: 'Total Value', align: 'right', render: (r) => <span className="font-mono font-medium">{formatCurrency(r.total_value)}</span> },
    { key: 'is_blocked', label: 'Status', render: (r) => <StatusTag status={r.is_blocked === 1 ? 'BLOCKED' : 'ACTIVE'} /> },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => openEditMat(r)} className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50">
            <Edit3 className="w-3 h-3" /> Edit
          </button>
          <button
            type="button"
            onClick={() => toggleBlockMaterial(r)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs border rounded ${
              r.is_blocked === 1 ? 'border-emerald-300 text-emerald-800' : 'border-red-300 text-red-700'
            }`}
          >
            {r.is_blocked === 1 ? <CheckCircle className="w-3 h-3" /> : <Ban className="w-3 h-3" />}
            {r.is_blocked === 1 ? 'Unblock' : 'Block'}
          </button>
        </div>
      ),
    },
  ];

  const stockCols: ColumnDef<MaterialStockRow>[] = [
    { key: 'material_code', label: 'Material', render: (r) => <span className="font-mono font-semibold">{r.material_code}</span> },
    { key: 'material_description', label: 'Description', render: (r) => r.material_description },
    { key: 'plant_code', label: 'Plant', render: (r) => <span className="font-mono">{r.plant_code} · {r.plant_name}</span> },
    { key: 'sloc_code', label: 'SLoc', render: (r) => <span className="font-mono">{r.sloc_code} · {r.sloc_name}</span> },
    { key: 'stock_unrestricted', label: 'Unrestricted', align: 'right', render: (r) => <span className="font-mono font-medium">{formatNumber(r.stock_unrestricted)} {r.base_uom}</span> },
    { key: 'stock_quality', label: 'Quality', align: 'right', render: (r) => <span className="font-mono">{formatNumber(r.stock_quality)}</span> },
    { key: 'stock_blocked', label: 'Blocked', align: 'right', render: (r) => <span className="font-mono">{formatNumber(r.stock_blocked)}</span> },
    { key: 'reorder_point', label: 'Reorder Pt', align: 'right', render: (r) => <span className="font-mono text-slate-500">{formatNumber(r.reorder_point)}</span> },
    { key: 'stock_value', label: 'Stock Value', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatCurrency(r.stock_value)}</span> },
  ];

  const mvtCols: ColumnDef<MovementRow>[] = [
    {
      key: 'mat_doc_number',
      label: 'Mat. Document',
      render: (r) => (
        <button type="button" onClick={() => onOpenDocFlow(r.mat_doc_number)} className="font-mono font-semibold text-[#0070F2] hover:underline">
          {r.mat_doc_number}
        </button>
      ),
    },
    { key: 'posting_date', label: 'Posting Date', render: (r) => <span className="font-mono">{r.posting_date}</span> },
    { key: 'movement_type', label: 'Mvt Type', render: (r) => <span className="font-mono font-semibold">{r.movement_type}</span> },
    { key: 'material_code', label: 'Material', render: (r) => <span><span className="font-mono font-medium">{r.material_code}</span> · {r.material_description}</span> },
    { key: 'plant_code', label: 'Plant / SLoc', render: (r) => <span className="font-mono">{r.plant_code}/{r.sloc_code}</span> },
    { key: 'quantity', label: 'Qty', align: 'right', render: (r) => <span className="font-mono">{r.debit_credit === 'S' ? '+' : '-'}{formatNumber(r.quantity)} {r.uom}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(r.amount)}</span> },
    { key: 'po_number', label: 'PO Ref', render: (r) => r.po_number ? <button type="button" onClick={() => onOpenDocFlow(r.po_number!)} className="font-mono text-[#0070F2] hover:underline">{r.po_number}</button> : '—' },
  ];

  const tab = ['master', 'stock', 'movements', 'extend'].includes(subTab) ? subTab : 'master';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Material Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Material Master (MM01/MM02/MM06), Plant Extensions (MMSC), Stock Overview (MMBE) &amp; Movements (MB51)
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'master', label: 'Materials (MM03)' },
            { id: 'stock', label: 'Stock Overview (MMBE)' },
            { id: 'movements', label: 'Movement History (MB51)' },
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

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setExtendForm({
              materialCode: materials[0]?.code || '',
              plantCode: plants[0]?.code || '1000',
              storageLocationId: String(slocs[0]?.id || 1),
              purchasingGroupCode: pgroups[0]?.code || '001',
              reorderPoint: '25',
              safetyStock: '10',
            });
            setExtendModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
        >
          <Layers className="w-3.5 h-3.5" />
          Extend Plant / SLoc (MMSC)
        </button>
        <button
          type="button"
          onClick={openCreateMat}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
        >
          <Plus className="w-3.5 h-3.5" />
          Create Material (MM01)
        </button>
      </div>

      {tab === 'master' && (
        <DataTable
          data={materials}
          columns={matCols}
          loading={loading}
          searchPlaceholder="Search material code, description, or group..."
          searchableText={(r) => `${r.code} ${r.description} ${r.material_type} ${r.material_group}`}
        />
      )}

      {tab === 'stock' && (
        <DataTable
          data={stockRows}
          columns={stockCols}
          loading={loading}
          searchPlaceholder="Filter by material, plant, or storage location..."
          searchableText={(r) => `${r.material_code} ${r.material_description} ${r.plant_code} ${r.sloc_code} ${r.sloc_name}`}
        />
      )}

      {tab === 'movements' && (
        <DataTable
          data={movements}
          columns={mvtCols}
          loading={loading}
          searchPlaceholder="Filter by document number, movement type (101, 201, 301), or material..."
          searchableText={(r) => `${r.mat_doc_number} ${r.movement_type} ${r.material_code} ${r.material_description} ${r.po_number || ''}`}
        />
      )}

      {/* Create/Edit Material Modal */}
      {matModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={submitMaterial} className="bg-white border border-slate-200 rounded-md w-full max-w-xl p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingMat ? `Edit Material ${editingMat.code} (MM02)` : 'Create Material Master (MM01)'}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Material Code</label>
                <input
                  required
                  disabled={Boolean(editingMat)}
                  value={matForm.code}
                  onChange={(e) => setMatForm({ ...matForm, code: e.target.value })}
                  placeholder="MAT-4001"
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Material Type</label>
                <select
                  disabled={Boolean(editingMat)}
                  value={matForm.materialType}
                  onChange={(e) => setMatForm({ ...matForm, materialType: e.target.value as Material['material_type'] })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded disabled:bg-slate-100"
                >
                  <option value="ROH">ROH — Raw Material</option>
                  <option value="HALB">HALB — Semi-Finished</option>
                  <option value="HAWA">HAWA — Trading Goods</option>
                  <option value="FERT">FERT — Finished Product</option>
                  <option value="NLAG">NLAG — Non-Stock Material</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  required
                  value={matForm.description}
                  onChange={(e) => setMatForm({ ...matForm, description: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Material Group</label>
                <input
                  required
                  value={matForm.materialGroup}
                  onChange={(e) => setMatForm({ ...matForm, materialGroup: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base UoM</label>
                <select
                  value={matForm.baseUom}
                  onChange={(e) => setMatForm({ ...matForm, baseUom: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  <option value="EA">EA — Each</option>
                  <option value="KG">KG — Kilogram</option>
                  <option value="M">M — Meter</option>
                  <option value="L">L — Liter</option>
                  <option value="BOX">BOX — Box</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Valuation Class</label>
                <select
                  value={matForm.valuationClass}
                  onChange={(e) => setMatForm({ ...matForm, valuationClass: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  <option value="3000">3000 — Raw Materials (GL 140000)</option>
                  <option value="3100">3100 — Trading Goods (GL 140500)</option>
                  <option value="7920">7920 — Finished Goods (GL 140500)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Price Control</label>
                <select
                  value={matForm.priceControl}
                  onChange={(e) => setMatForm({ ...matForm, priceControl: e.target.value as 'V' | 'S' })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  <option value="V">V — Moving Average Price</option>
                  <option value="S">S — Standard Price</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Moving Avg Price ($)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={matForm.movingAvgPrice}
                  onChange={(e) => setMatForm({ ...matForm, movingAvgPrice: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Standard Price ($)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={matForm.standardPrice}
                  onChange={(e) => setMatForm({ ...matForm, standardPrice: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              {!editingMat && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Initial Plant</label>
                    <select
                      value={matForm.plantCode}
                      onChange={(e) => {
                        const plantCode = e.target.value;
                        const sl = slocs.find((s) => s.plant_code === plantCode);
                        setMatForm({ ...matForm, plantCode, storageLocationId: String(sl?.id || '') });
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
                      value={matForm.storageLocationId}
                      onChange={(e) => setMatForm({ ...matForm, storageLocationId: e.target.value })}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                    >
                      {slocs.filter((s) => s.plant_code === matForm.plantCode).map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMatModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">
                Save Material
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Extend Plant / SLoc Modal */}
      {extendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={submitExtend} className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Extend Material to Plant / Storage Location (MMSC)</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
              <select
                value={extendForm.materialCode}
                onChange={(e) => setExtendForm({ ...extendForm, materialCode: e.target.value })}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
              >
                {materials.map((m) => (
                  <option key={m.code} value={m.code}>{m.code} — {m.description}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plant</label>
                <select
                  value={extendForm.plantCode}
                  onChange={(e) => {
                    const pc = e.target.value;
                    const firstSl = slocs.find((s) => s.plant_code === pc);
                    setExtendForm({ ...extendForm, plantCode: pc, storageLocationId: String(firstSl?.id || '') });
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
                  value={extendForm.storageLocationId}
                  onChange={(e) => setExtendForm({ ...extendForm, storageLocationId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {slocs.filter((s) => s.plant_code === extendForm.plantCode).map((s) => (
                    <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExtendModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">
                Extend View
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
