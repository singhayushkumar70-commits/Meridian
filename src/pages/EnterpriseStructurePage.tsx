import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Ban, CheckCircle, Edit3 } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import type { CompanyCode, Plant, StorageLocation, PurchasingOrg, PurchasingGroup, Vendor } from '../types/erp';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { FeedbackBanner, StatusTag } from '../components/StatusTag';

interface StructureBundle {
  companyCodes: CompanyCode[];
  plants: Plant[];
  storageLocations: StorageLocation[];
  purchasingOrgs: PurchasingOrg[];
  orgPlantAssignments: Array<{ purchasing_org_code: string; plant_code: string; purchasing_org_name: string; plant_name: string }>;
  purchasingGroups: PurchasingGroup[];
}

export function EnterpriseStructurePage({
  subTab,
  onChangeSubTab,
}: {
  subTab: string;
  onChangeSubTab: (tab: string) => void;
}) {
  const [structure, setStructure] = useState<StructureBundle | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // Org Forms
  const [orgModal, setOrgModal] = useState<'company' | 'plant' | 'sloc' | 'porg' | 'assign' | 'pgroup' | null>(null);
  const [orgForm, setOrgForm] = useState<Record<string, string>>({});

  // Vendor Form
  const [vendorModal, setVendorModal] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [vendorForm, setVendorForm] = useState({
    code: '',
    name: '',
    companyCode: '1000',
    purchasingOrgCode: '1000',
    taxId: '',
    gstRate: '10',
    paymentTerms: 'NET30',
    currency: 'USD',
    street: '',
    city: '',
    country: 'US',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [st, vds] = await Promise.all([
        apiFetch<StructureBundle>('/api/enterprise/structure'),
        apiFetch<Vendor[]>('/api/enterprise/vendors'),
      ]);
      setStructure(st);
      setVendors(vds);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load enterprise data' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submitOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const endpoints: Record<string, string> = {
        company: '/api/enterprise/company-codes',
        plant: '/api/enterprise/plants',
        sloc: '/api/enterprise/storage-locations',
        porg: '/api/enterprise/purchasing-orgs',
        assign: '/api/enterprise/assignments',
        pgroup: '/api/enterprise/purchasing-groups',
      };
      await apiFetch(endpoints[orgModal!], {
        method: 'POST',
        body: JSON.stringify(orgForm),
      });
      setFeedback({ type: 'success', message: 'Organizational unit saved successfully.' });
      setOrgModal(null);
      setOrgForm({});
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Save failed' });
    }
  };

  const openNewVendor = () => {
    setEditingVendor(null);
    setVendorForm({
      code: '',
      name: '',
      companyCode: structure?.companyCodes[0]?.code || '1000',
      purchasingOrgCode: structure?.purchasingOrgs[0]?.code || '1000',
      taxId: '',
      gstRate: '10',
      paymentTerms: 'NET30',
      currency: 'USD',
      street: '',
      city: '',
      country: 'US',
    });
    setVendorModal(true);
  };

  const openEditVendor = (v: Vendor) => {
    setEditingVendor(v);
    setVendorForm({
      code: v.code,
      name: v.name,
      companyCode: v.company_code,
      purchasingOrgCode: v.purchasing_org_code,
      taxId: v.tax_id,
      gstRate: String(v.gst_rate),
      paymentTerms: v.payment_terms,
      currency: v.currency,
      street: v.street,
      city: v.city,
      country: v.country,
    });
    setVendorModal(true);
  };

  const submitVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingVendor) {
        await apiFetch(`/api/enterprise/vendors/${editingVendor.code}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: vendorForm.name,
            taxId: vendorForm.taxId,
            gstRate: Number(vendorForm.gstRate),
            paymentTerms: vendorForm.paymentTerms,
            street: vendorForm.street,
            city: vendorForm.city,
            country: vendorForm.country,
          }),
        });
        setFeedback({ type: 'success', message: `Vendor ${editingVendor.code} updated (XK02).` });
      } else {
        await apiFetch('/api/enterprise/vendors', {
          method: 'POST',
          body: JSON.stringify({
            ...vendorForm,
            gstRate: Number(vendorForm.gstRate),
          }),
        });
        setFeedback({ type: 'success', message: `Vendor ${vendorForm.code.toUpperCase()} created (XK01).` });
      }
      setVendorModal(false);
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Vendor save failed' });
    }
  };

  const toggleBlockVendor = async (v: Vendor) => {
    try {
      await apiFetch(`/api/enterprise/vendors/${v.code}`, {
        method: 'PATCH',
        body: JSON.stringify({ isBlocked: v.is_blocked !== 1 }),
      });
      setFeedback({
        type: 'success',
        message: `Vendor ${v.code} ${v.is_blocked === 1 ? 'unblocked' : 'blocked'} (XK05).`,
      });
      load();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Action failed' });
    }
  };

  const vendorCols: ColumnDef<Vendor>[] = [
    { key: 'code', label: 'Vendor Code', render: (r) => <span className="font-mono font-semibold text-slate-900">{r.code}</span> },
    { key: 'name', label: 'Supplier Name', render: (r) => <span className="font-medium text-slate-900">{r.name}</span> },
    { key: 'city', label: 'Location', render: (r) => `${r.city}, ${r.country}` },
    { key: 'payment_terms', label: 'Terms', render: (r) => <span className="font-mono">{r.payment_terms}</span> },
    { key: 'gst_rate', label: 'GST %', align: 'right', render: (r) => <span className="font-mono">{r.gst_rate}%</span> },
    { key: 'open_payable', label: 'Open AP', align: 'right', render: (r) => <span className="font-mono">{formatCurrency(r.open_payable ?? 0)}</span> },
    {
      key: 'is_blocked',
      label: 'Status',
      render: (r) => <StatusTag status={r.is_blocked === 1 ? 'BLOCKED' : 'ACTIVE'} />,
    },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openEditVendor(r)}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
          >
            <Edit3 className="w-3 h-3" /> Edit
          </button>
          <button
            type="button"
            onClick={() => toggleBlockVendor(r)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs border rounded ${
              r.is_blocked === 1
                ? 'border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                : 'border-red-300 text-red-700 hover:bg-red-50'
            }`}
          >
            {r.is_blocked === 1 ? <CheckCircle className="w-3 h-3" /> : <Ban className="w-3 h-3" />}
            {r.is_blocked === 1 ? 'Unblock' : 'Block'}
          </button>
        </div>
      ),
    },
  ];

  const activeTab = subTab === 'vendors' ? 'vendors' : 'org';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Enterprise Structure &amp; Vendor Master</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Organizational Hierarchy (OX02, OX10, OX09, OX08, OX17, OME4) &amp; Vendor Master (XK01/XK02/XK05)
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          <button
            type="button"
            onClick={() => onChangeSubTab('org')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              activeTab === 'org' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Org Structure (OX02–OX17)
          </button>
          <button
            type="button"
            onClick={() => onChangeSubTab('vendors')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              activeTab === 'vendors' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Vendor Master (XK01)
          </button>
        </div>
      </div>

      {feedback && <FeedbackBanner type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      {activeTab === 'vendors' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openNewVendor}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Vendor (XK01)
            </button>
          </div>
          <DataTable
            data={vendors}
            columns={vendorCols}
            loading={loading}
            searchPlaceholder="Search vendor code, name, or city..."
            searchableText={(r) => `${r.code} ${r.name} ${r.city} ${r.tax_id}`}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Company Codes OX02 */}
          <div className="bg-white border border-slate-200 rounded-md p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Company Codes (OX02)</h2>
                <p className="text-xs text-slate-500">Legal accounting entities</p>
              </div>
              <button
                type="button"
                onClick={() => { setOrgForm({ currency: 'USD', fiscalYearVariant: 'K4', country: 'US' }); setOrgModal('company'); }}
                className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
              >
                + Add
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {structure?.companyCodes.map((cc) => (
                <div key={cc.code} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{cc.code}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="font-medium text-slate-800">{cc.name}</span>
                  </div>
                  <span className="font-mono text-slate-500">{cc.city}, {cc.country} · {cc.currency}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Plants OX10 */}
          <div className="bg-white border border-slate-200 rounded-md p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Plants (OX10)</h2>
                <p className="text-xs text-slate-500">Operational manufacturing &amp; distribution sites</p>
              </div>
              <button
                type="button"
                onClick={() => { setOrgForm({ companyCode: structure?.companyCodes[0]?.code || '1000', country: 'US' }); setOrgModal('plant'); }}
                className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
              >
                + Add
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {structure?.plants.map((p) => (
                <div key={p.code} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{p.code}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="font-medium text-slate-800">{p.name}</span>
                  </div>
                  <span className="font-mono text-slate-500">CoCd {p.company_code} · {p.city}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Storage Locations OX09 */}
          <div className="bg-white border border-slate-200 rounded-md p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Storage Locations (OX09)</h2>
                <p className="text-xs text-slate-500">Physical stock bins inside plants</p>
              </div>
              <button
                type="button"
                onClick={() => { setOrgForm({ plantCode: structure?.plants[0]?.code || '1000' }); setOrgModal('sloc'); }}
                className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
              >
                + Add
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {structure?.storageLocations.map((sl) => (
                <div key={sl.id} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{sl.plant_code}/{sl.code}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-800">{sl.name}</span>
                  </div>
                  <span className="text-slate-500">{sl.plant_name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Purchasing Orgs & Assignments OX08 / OX17 */}
          <div className="bg-white border border-slate-200 rounded-md p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Purchasing Orgs &amp; Plant Assignments (OX08 / OX17)</h2>
                <p className="text-xs text-slate-500">Procurement negotiation &amp; plant links</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => { setOrgForm({ companyCode: structure?.companyCodes[0]?.code || '1000' }); setOrgModal('porg'); }}
                  className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
                >
                  + P.Org
                </button>
                <button
                  type="button"
                  onClick={() => { setOrgForm({ purchasingOrgCode: structure?.purchasingOrgs[0]?.code || '1000', plantCode: structure?.plants[0]?.code || '1000' }); setOrgModal('assign'); }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
                >
                  + Assign
                </button>
              </div>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {structure?.purchasingOrgs.map((po) => (
                <div key={po.code} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{po.code}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="font-medium text-slate-800">{po.name}</span>
                  </div>
                  <span className="font-mono text-slate-500">CoCd {po.company_code}</span>
                </div>
              ))}
              {structure?.orgPlantAssignments.map((a, idx) => (
                <div key={idx} className="py-2 flex items-center justify-between text-slate-600">
                  <span>
                    Link: <span className="font-mono font-medium text-slate-900">{a.purchasing_org_code}</span> → Plant{' '}
                    <span className="font-mono font-medium text-slate-900">{a.plant_code}</span>
                  </span>
                  <span>{a.plant_name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Purchasing Groups OME4 */}
          <div className="bg-white border border-slate-200 rounded-md p-4 lg:col-span-2">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Purchasing Groups (OME4)</h2>
                <p className="text-xs text-slate-500">Operational buyers responsible for categories</p>
              </div>
              <button
                type="button"
                onClick={() => { setOrgForm({}); setOrgModal('pgroup'); }}
                className="px-2.5 py-1 text-xs font-medium text-[#0070F2] border border-[#0070F2]/30 rounded hover:bg-sky-50"
              >
                + Add Group
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {structure?.purchasingGroups.map((pg) => (
                <div key={pg.code} className="border border-slate-200 rounded p-3">
                  <div className="font-mono font-semibold text-slate-900">{pg.code} · {pg.name}</div>
                  <div className="mt-1 text-slate-600">Buyer: {pg.buyer_name}</div>
                  <div className="mt-0.5 text-slate-500 font-mono text-[11px]">{pg.email}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Org Unit Modal */}
      {orgModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={submitOrg} className="bg-white border border-slate-200 rounded-md w-full max-w-md p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Create Organizational Unit</h3>
            {(orgModal === 'company' || orgModal === 'plant' || orgModal === 'porg' || orgModal === 'pgroup' || orgModal === 'sloc') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                <input
                  required
                  value={orgForm.code || ''}
                  onChange={(e) => setOrgForm({ ...orgForm, code: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
            )}
            {orgModal !== 'assign' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Name</label>
                <input
                  required
                  value={orgForm.name || ''}
                  onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                />
              </div>
            )}
            {(orgModal === 'plant' || orgModal === 'porg') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Company Code</label>
                <select
                  value={orgForm.companyCode || ''}
                  onChange={(e) => setOrgForm({ ...orgForm, companyCode: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {structure?.companyCodes.map((cc) => (
                    <option key={cc.code} value={cc.code}>{cc.code} — {cc.name}</option>
                  ))}
                </select>
              </div>
            )}
            {orgModal === 'sloc' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plant</label>
                <select
                  value={orgForm.plantCode || ''}
                  onChange={(e) => setOrgForm({ ...orgForm, plantCode: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  {structure?.plants.map((p) => (
                    <option key={p.code} value={p.code}>{p.code} — {p.name}</option>
                  ))}
                </select>
              </div>
            )}
            {orgModal === 'assign' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Purchasing Org</label>
                  <select
                    value={orgForm.purchasingOrgCode || ''}
                    onChange={(e) => setOrgForm({ ...orgForm, purchasingOrgCode: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                  >
                    {structure?.purchasingOrgs.map((po) => (
                      <option key={po.code} value={po.code}>{po.code} — {po.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plant</label>
                  <select
                    value={orgForm.plantCode || ''}
                    onChange={(e) => setOrgForm({ ...orgForm, plantCode: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                  >
                    {structure?.plants.map((p) => (
                      <option key={p.code} value={p.code}>{p.code} — {p.name}</option>
                    ))}
                  </select>
                </div>
              </>
            )}
            {(orgModal === 'company' || orgModal === 'plant') && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    required
                    value={orgForm.city || ''}
                    onChange={(e) => setOrgForm({ ...orgForm, city: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                  <input
                    required
                    value={orgForm.country || 'US'}
                    onChange={(e) => setOrgForm({ ...orgForm, country: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                  />
                </div>
              </div>
            )}
            {orgModal === 'pgroup' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lead Buyer Name</label>
                <input
                  required
                  value={orgForm.buyerName || ''}
                  onChange={(e) => setOrgForm({ ...orgForm, buyerName: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOrgModal(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Vendor Modal */}
      {vendorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={submitVendor} className="bg-white border border-slate-200 rounded-md w-full max-w-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingVendor ? `Edit Vendor ${editingVendor.code} (XK02)` : 'Create Vendor Master (XK01)'}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Code</label>
                <input
                  required
                  disabled={Boolean(editingVendor)}
                  value={vendorForm.code}
                  onChange={(e) => setVendorForm({ ...vendorForm, code: e.target.value })}
                  placeholder="V1005"
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Name</label>
                <input
                  required
                  value={vendorForm.name}
                  onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tax / GST ID</label>
                <input
                  value={vendorForm.taxId}
                  onChange={(e) => setVendorForm({ ...vendorForm, taxId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">GST / Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={vendorForm.gstRate}
                  onChange={(e) => setVendorForm({ ...vendorForm, gstRate: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Terms</label>
                <select
                  value={vendorForm.paymentTerms}
                  onChange={(e) => setVendorForm({ ...vendorForm, paymentTerms: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                >
                  <option value="NET15">NET15</option>
                  <option value="NET30">NET30</option>
                  <option value="NET45">NET45</option>
                  <option value="NET60">NET60</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                <input
                  required
                  value={vendorForm.city}
                  onChange={(e) => setVendorForm({ ...vendorForm, city: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setVendorModal(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-[#0070F2] rounded">
                Save Vendor
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
