import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  LayoutDashboard,
  Building2,
  Boxes,
  ShoppingCart,
  Warehouse,
  FileCheck2,
  Landmark,
  BarChart3,
  Settings,
  Search,
  RotateCcw,
  Menu,
  X,
  Terminal,
  Users,
  ClipboardList,
  FileText,
  PackageCheck,
  Bot,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { TCODE_REGISTRY, type ModuleId, type TCodeEntry } from '../lib/tcodeRegistry';
import { ErpAssistantDrawer } from './ErpAssistantDrawer';

interface SidebarItem {
  key: string;
  module: ModuleId;
  subTab?: string;
  label: string;
  tcode: string;
  icon: React.ComponentType<{ className?: string }>;
}

const P2P_SHORTCUTS: SidebarItem[] = [
  { key: 'sc-vendors', module: 'enterprise', subTab: 'vendors', label: 'Vendor Management', tcode: 'XK01', icon: Users },
  { key: 'sc-prs', module: 'procurement', subTab: 'prs', label: 'Purchase Requisitions', tcode: 'ME51N', icon: ClipboardList },
  { key: 'sc-pos', module: 'procurement', subTab: 'pos', label: 'Purchase Orders (PO)', tcode: 'ME21N', icon: FileText },
  { key: 'sc-gr', module: 'inventory', subTab: 'migo', label: 'Goods Receipt (GR)', tcode: 'MIGO', icon: PackageCheck },
];

const NAV_MODULES: SidebarItem[] = [
  { key: 'mod-dashboard', module: 'dashboard', label: 'P2P Cockpit', tcode: 'HOME', icon: LayoutDashboard },
  { key: 'mod-enterprise', module: 'enterprise', subTab: 'org', label: 'Enterprise Structure', tcode: 'OX02', icon: Building2 },
  { key: 'mod-materials', module: 'materials', label: 'Material Management', tcode: 'MM01', icon: Boxes },
  { key: 'mod-procurement', module: 'procurement', subTab: 'rfqs', label: 'Sourcing & RFQ/Contracts', tcode: 'ME41', icon: ShoppingCart },
  { key: 'mod-inventory', module: 'inventory', subTab: 'docs', label: 'Inventory & Warehouse', tcode: 'MB03', icon: Warehouse },
  { key: 'mod-invoices', module: 'invoices', label: 'Invoice Verification', tcode: 'MIRO', icon: FileCheck2 },
  { key: 'mod-finance', module: 'finance', label: 'Financial Accounting', tcode: 'F-53', icon: Landmark },
  { key: 'mod-reports', module: 'reports', label: 'Reports & Analytics', tcode: 'REPT', icon: BarChart3 },
  { key: 'mod-system', module: 'system', label: 'System & RBAC', tcode: 'SNRO', icon: Settings },
];

const MODULE_LABELS: Record<ModuleId, string> = {
  dashboard: 'P2P Cockpit',
  enterprise: 'Enterprise & Vendors',
  materials: 'Material Management',
  procurement: 'Procurement',
  inventory: 'Inventory Management',
  invoices: 'Invoice Verification',
  finance: 'Financial Accounting',
  reports: 'Reports & Analytics',
  system: 'System & RBAC',
};

function isItemActive(item: SidebarItem, activeModule: ModuleId, activeSubTab: string): boolean {
  if (item.module !== activeModule) return false;
  if (item.key === 'sc-vendors') return activeSubTab === 'vendors';
  if (item.key === 'mod-enterprise') return activeSubTab !== 'vendors';
  if (item.key === 'sc-prs') return activeSubTab === 'prs';
  if (item.key === 'sc-pos') return activeSubTab === 'pos';
  if (item.key === 'mod-procurement') return !['prs', 'pos'].includes(activeSubTab);
  if (item.key === 'sc-gr') return activeSubTab === 'migo';
  if (item.key === 'mod-inventory') return activeSubTab !== 'migo';
  return true;
}

export function Layout({
  activeModule,
  activeSubTab,
  onNavigate,
  children,
}: {
  activeModule: ModuleId;
  activeSubTab: string;
  onNavigate: (module: ModuleId, subTab?: string) => void;
  children: React.ReactNode;
}) {
  const { user, returnToAdmin } = useAuth();
  const [cmdInput, setCmdInput] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const cmdRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (cmdRef.current && !cmdRef.current.contains(e.target as Node)) {
        setCmdOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const cmdMatches = useMemo(() => {
    const clean = cmdInput.replace(/^\/n/i, '').trim().toLowerCase();
    if (!clean) return TCODE_REGISTRY.slice(0, 8);
    return TCODE_REGISTRY.filter(
      (t) =>
        t.tcode.toLowerCase().includes(clean) ||
        t.title.toLowerCase().includes(clean) ||
        t.description.toLowerCase().includes(clean)
    ).slice(0, 10);
  }, [cmdInput]);

  const executeTCode = (entry: TCodeEntry) => {
    onNavigate(entry.module, entry.subTab);
    setCmdInput('');
    setCmdOpen(false);
    setMobileNavOpen(false);
  };

  const handleCmdKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && cmdMatches.length > 0) {
      e.preventDefault();
      executeTCode(cmdMatches[0]);
    } else if (e.key === 'Escape') {
      setCmdOpen(false);
    }
  };

  const renderSidebarNav = (closeMobile?: boolean) => (
    <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-4">
      <div>
        <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Core P2P Operations
        </div>
        <div className="space-y-0.5">
          {P2P_SHORTCUTS.map((item) => {
            const Icon = item.icon;
            const isActive = isItemActive(item, activeModule, activeSubTab);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onNavigate(item.module, item.subTab);
                  if (closeMobile) setMobileNavOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded text-left text-[13px] transition-colors ${
                  isActive
                    ? 'bg-[#0070F2] text-white font-medium'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className={`text-[10px] font-mono shrink-0 ${isActive ? 'text-sky-100' : 'text-slate-500'}`}>
                  {item.tcode}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          ERP Modules
        </div>
        <div className="space-y-0.5">
          {NAV_MODULES.map((item) => {
            const Icon = item.icon;
            const isActive = isItemActive(item, activeModule, activeSubTab);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onNavigate(item.module, item.subTab);
                  if (closeMobile) setMobileNavOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded text-left text-[13px] transition-colors ${
                  isActive
                    ? 'bg-[#0070F2] text-white font-medium'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className={`text-[10px] font-mono shrink-0 ${isActive ? 'text-sky-100' : 'text-slate-500'}`}>
                  {item.tcode}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#f5f6f7] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-slate-900 text-slate-100 border-r border-slate-800">
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
          <button
            type="button"
            onClick={() => onNavigate('dashboard', 'overview')}
            className="text-left whitespace-nowrap shrink-0"
          >
            <span className="text-sm font-bold tracking-tight text-white">Meridian S/4</span>
          </button>
          <span className="text-[11px] font-mono text-slate-400">ERP 2026</span>
        </div>

        {renderSidebarNav(false)}

        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded text-left text-xs font-medium bg-slate-800 text-sky-300 border border-slate-700 hover:bg-slate-700 hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2">
              <Bot className="w-4 h-4 shrink-0" />
              <span>ERP AI Guide</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">ASK</span>
          </button>
        </div>

        <div className="p-3 border-t border-slate-800 text-xs text-slate-400">
          <div className="font-medium text-slate-200 truncate">{user?.full_name}</div>
          <div className="mt-0.5 flex items-center justify-between font-mono text-[11px]">
            <span>{user?.username}</span>
            <span className="text-sky-400">{user?.role}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-64 bg-slate-900 text-slate-100 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
              <span className="text-sm font-bold text-white">Meridian S/4</span>
              <button type="button" onClick={() => setMobileNavOpen(false)} className="p-1.5 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarNav(true)}
            <div className="p-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setAiOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded text-xs font-medium bg-slate-800 text-sky-300 border border-slate-700 hover:bg-slate-700"
              >
                <Bot className="w-4 h-4" />
                Open ERP AI Guide
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract: Breadcrumb | T-Code Command Bar | User Action) */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded border border-slate-200 text-slate-700"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
              <span className="font-semibold text-slate-900">{MODULE_LABELS[activeModule]}</span>
              <span aria-hidden="true">/</span>
              <span className="font-mono text-slate-600">{activeSubTab}</span>
            </div>
          </div>

          {/* Searchable T-Code Command Field */}
          <div ref={cmdRef} className="relative flex-1 max-w-md hidden sm:block">
            <div className="relative flex items-center">
              <Terminal className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={cmdInput}
                onFocus={() => setCmdOpen(true)}
                onChange={(e) => {
                  setCmdInput(e.target.value);
                  setCmdOpen(true);
                }}
                onKeyDown={handleCmdKeyDown}
                placeholder="Enter T-Code (e.g. ME21N, MIGO, MIRO, F-53) or search..."
                className="w-full pl-8 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20 focus:border-[#0070F2]"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 pointer-events-none" />
            </div>

            {cmdOpen && (
              <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-80 overflow-y-auto z-50 divide-y divide-slate-100">
                {cmdMatches.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500">No matching transaction codes.</div>
                ) : (
                  cmdMatches.map((entry) => (
                    <button
                      key={entry.tcode}
                      type="button"
                      onClick={() => executeTCode(entry)}
                      className="w-full px-3.5 py-2 text-left hover:bg-sky-50/80 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">{entry.title}</div>
                        <div className="text-[11px] text-slate-500 truncate">{entry.description}</div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-[#0070F2] shrink-0">
                        /{entry.tcode}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* User Role Indicator / Return to Admin (when testing non-admin role) */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-600 whitespace-nowrap">
              {user?.username} · <span className="font-mono font-medium text-slate-900">{user?.role}</span>
            </span>
            {user?.role !== 'ADMIN' && (
              <button
                type="button"
                onClick={() => returnToAdmin()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Return to Admin
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Floating ERP AI Guide Button */}
      {!aiOpen && (
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 border border-slate-700 rounded-md shadow-lg hover:bg-slate-800 transition-colors"
        >
          <Bot className="w-4 h-4 text-sky-400" />
          Ask ERP AI Guide
        </button>
      )}

      <ErpAssistantDrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        activeModule={activeModule}
        activeSubTab={activeSubTab}
        onNavigate={onNavigate}
      />
    </div>
  );
}
