import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthGate } from './components/AuthGate';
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
  const { user, loading } = useAuth();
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
    return <AuthGate />;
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
