import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { DocumentFlowModal } from './components/DocumentFlowModal';
import type { ModuleId } from './lib/tcodeRegistry';
import { DashboardPage } from './pages/DashboardPage';
import { EnterpriseStructurePage } from './pages/EnterpriseStructurePage';
import { MaterialManagementPage } from './pages/MaterialManagementPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { InventoryManagementPage } from './pages/InventoryManagementPage';
import { InvoiceManagementPage } from './pages/InvoiceManagementPage';
import { FinancialAccountingPage } from './pages/FinancialAccountingPage';
import { ReportsPage } from './pages/ReportsPage';
import { SystemAdminPage } from './pages/SystemAdminPage';

const DEFAULT_SUBTAB: Record<ModuleId, string> = {
  dashboard: 'overview',
  enterprise: 'org',
  materials: 'master',
  procurement: 'pos',
  inventory: 'migo',
  invoices: 'create',
  finance: 'pay',
  reports: 'stock',
  system: 'snro',
};

function ErpWorkspace() {
  const { user, loading, error, returnToAdmin } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [activeSubTab, setActiveSubTab] = useState<string>('overview');
  const [docFlowTarget, setDocFlowTarget] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f5f6f7] flex items-center justify-center text-sm text-slate-600">
        Initializing Meridian S/4 Enterprise Session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f5f6f7] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-md p-6 max-w-md w-full space-y-3 text-center">
          <div className="text-sm font-semibold text-slate-900">Unable to connect to Meridian S/4</div>
          <div className="text-xs text-red-700">{error || 'Session initialization failed.'}</div>
          <button
            type="button"
            onClick={() => returnToAdmin()}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8]"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const navigate = (mod: ModuleId, subTab?: string) => {
    setActiveModule(mod);
    setActiveSubTab(subTab || DEFAULT_SUBTAB[mod]);
  };

  return (
    <Layout activeModule={activeModule} activeSubTab={activeSubTab} onNavigate={navigate}>
      {activeModule === 'dashboard' && (
        <DashboardPage onNavigate={navigate} onOpenDocFlow={setDocFlowTarget} />
      )}
      {activeModule === 'enterprise' && (
        <EnterpriseStructurePage subTab={activeSubTab} onChangeSubTab={setActiveSubTab} />
      )}
      {activeModule === 'materials' && (
        <MaterialManagementPage
          subTab={activeSubTab}
          onChangeSubTab={setActiveSubTab}
          onOpenDocFlow={setDocFlowTarget}
        />
      )}
      {activeModule === 'procurement' && (
        <ProcurementPage
          subTab={activeSubTab}
          onChangeSubTab={setActiveSubTab}
          onOpenDocFlow={setDocFlowTarget}
        />
      )}
      {activeModule === 'inventory' && (
        <InventoryManagementPage
          subTab={activeSubTab}
          onChangeSubTab={setActiveSubTab}
          onOpenDocFlow={setDocFlowTarget}
        />
      )}
      {activeModule === 'invoices' && (
        <InvoiceManagementPage
          subTab={activeSubTab}
          onChangeSubTab={setActiveSubTab}
          onOpenDocFlow={setDocFlowTarget}
        />
      )}
      {activeModule === 'finance' && (
        <FinancialAccountingPage
          subTab={activeSubTab}
          onChangeSubTab={setActiveSubTab}
          onOpenDocFlow={setDocFlowTarget}
        />
      )}
      {activeModule === 'reports' && (
        <ReportsPage
          subTab={activeSubTab}
          onChangeSubTab={setActiveSubTab}
          onOpenDocFlow={setDocFlowTarget}
        />
      )}
      {activeModule === 'system' && (
        <SystemAdminPage subTab={activeSubTab} onChangeSubTab={setActiveSubTab} />
      )}

      <DocumentFlowModal docNumber={docFlowTarget} onClose={() => setDocFlowTarget(null)} />
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ErpWorkspace />
    </AuthProvider>
  );
}
