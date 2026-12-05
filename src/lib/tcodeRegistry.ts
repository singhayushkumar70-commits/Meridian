export type ModuleId =
  | 'dashboard'
  | 'enterprise'
  | 'materials'
  | 'procurement'
  | 'inventory'
  | 'invoices'
  | 'finance'
  | 'reports'
  | 'system';

export interface TCodeEntry {
  tcode: string;
  title: string;
  module: ModuleId;
  subTab: string;
  description: string;
}

export const TCODE_REGISTRY: TCodeEntry[] = [
  { tcode: 'HOME', title: 'P2P Executive Cockpit', module: 'dashboard', subTab: 'overview', description: 'Live Procure-to-Pay KPIs, worklist, and workflow tracker' },
  { tcode: 'OX02', title: 'Company Code Maintenance', module: 'enterprise', subTab: 'org', description: 'Create and display company codes' },
  { tcode: 'OX10', title: 'Plant Definition', module: 'enterprise', subTab: 'org', description: 'Define manufacturing plants and hubs' },
  { tcode: 'OX09', title: 'Storage Location Maintenance', module: 'enterprise', subTab: 'org', description: 'Maintain plant storage locations' },
  { tcode: 'OX08', title: 'Purchasing Organization', module: 'enterprise', subTab: 'org', description: 'Define purchasing organizations' },
  { tcode: 'OX17', title: 'Org Unit Assignments', module: 'enterprise', subTab: 'org', description: 'Assign purchasing orgs to plants' },
  { tcode: 'OME4', title: 'Purchasing Groups', module: 'enterprise', subTab: 'org', description: 'Maintain buyer purchasing groups' },
  { tcode: 'XK01', title: 'Vendor Management & Master', module: 'enterprise', subTab: 'vendors', description: 'Create, edit, and block supplier master records' },

  { tcode: 'MM01', title: 'Create Material Master', module: 'materials', subTab: 'master', description: 'Create raw, semi-finished, trading, or finished materials' },
  { tcode: 'MM03', title: 'Display Material Master', module: 'materials', subTab: 'master', description: 'View and edit material valuation and purchasing views' },
  { tcode: 'MMSC', title: 'Extend Storage Locations', module: 'materials', subTab: 'extend', description: 'Extend materials to plants and storage locations' },
  { tcode: 'MMBE', title: 'Stock Overview', module: 'materials', subTab: 'stock', description: 'Real-time stock across plants, storage locations, and stock types' },
  { tcode: 'MB51', title: 'Material Movement History', module: 'materials', subTab: 'movements', description: 'Audit all goods receipts, issues, and stock transfers' },

  { tcode: 'ME51N', title: 'Purchase Requisitions', module: 'procurement', subTab: 'prs', description: 'Create purchase requisitions for internal demand' },
  { tcode: 'ME54N', title: 'Approve Purchase Requisition', module: 'procurement', subTab: 'prs', description: 'Release or reject pending purchase requisitions' },
  { tcode: 'ME41', title: 'Request for Quotation (RFQ)', module: 'procurement', subTab: 'rfqs', description: 'Issue RFQs to multiple vendors' },
  { tcode: 'ME49', title: 'Price Comparison & Award', module: 'procurement', subTab: 'rfqs', description: 'Compare vendor quotations and award winning PO' },
  { tcode: 'ME11', title: 'Purchase Info Records (PIR)', module: 'procurement', subTab: 'sourcing', description: 'Maintain vendor-material net prices and lead times' },
  { tcode: 'ME01', title: 'Source List Maintenance', module: 'procurement', subTab: 'sourcing', description: 'Manage fixed and blocked vendors per material/plant' },
  { tcode: 'ME31K', title: 'Outline Agreements & Contracts', module: 'procurement', subTab: 'agreements', description: 'Create contracts and scheduling agreements' },
  { tcode: 'ME21N', title: 'Create Purchase Order', module: 'procurement', subTab: 'pos', description: 'Create vendor purchase orders with tax and pricing' },
  { tcode: 'ME29N', title: 'Release Purchase Order', module: 'procurement', subTab: 'pos', description: 'Approve and release POs for goods receipt' },
  { tcode: 'ME59N', title: 'Auto-Create PO from PR', module: 'procurement', subTab: 'prs', description: 'Convert approved PRs automatically into POs' },

  { tcode: 'MIGO', title: 'Goods Movement (GR / GI / Transfer)', module: 'inventory', subTab: 'migo', description: 'Post 101 GR, 122 Return, 201/261 GI, 301/311 Transfers' },
  { tcode: 'MB03', title: 'Material Documents & Reversal', module: 'inventory', subTab: 'docs', description: 'Display material documents and reverse via MBST' },
  { tcode: 'MB21', title: 'Material Reservations', module: 'inventory', subTab: 'reservations', description: 'Reserve stock for cost centers or production' },
  { tcode: 'MI01', title: 'Physical Inventory & Cycle Count', module: 'inventory', subTab: 'physical', description: 'Create count sheets, enter counts (MI04), post variance (MI07)' },
  { tcode: 'MSC1N', title: 'Batch Management', module: 'inventory', subTab: 'batches', description: 'Track batch numbers, manufacturing, and expiry dates' },

  { tcode: 'MIRO', title: 'Supplier Invoice Verification', module: 'invoices', subTab: 'create', description: 'Post vendor invoices, credit/debit memos with 3-way match' },
  { tcode: 'MRBR', title: 'Release Blocked Invoices', module: 'invoices', subTab: 'list', description: 'Inspect variance blocks and release invoices for payment' },
  { tcode: 'MR8M', title: 'Reverse Supplier Invoice', module: 'invoices', subTab: 'list', description: 'Cancel posted invoices and generate reversal accounting docs' },

  { tcode: 'F-53', title: 'Post Vendor Payment', module: 'finance', subTab: 'pay', description: 'Process outgoing vendor payments and clear AP liabilities' },
  { tcode: 'FBL1N', title: 'Vendor Account Ledger', module: 'finance', subTab: 'ledger', description: 'View vendor line-item payables and open balances' },
  { tcode: 'FB03', title: 'Accounting Documents', module: 'finance', subTab: 'accdocs', description: 'Inspect WE, RE, KZ, WA, WI, AB general ledger postings' },
  { tcode: 'FS10N', title: 'GL Balances & Account Determination', module: 'finance', subTab: 'gl', description: 'Real-time General Ledger balances and OBYC mappings' },
  { tcode: 'MB5S', title: 'GR/IR Clearing Reconciliation', module: 'finance', subTab: 'grir', description: 'Reconcile Goods Receipts against Invoice Receipts' },

  { tcode: 'REPT', title: 'ERP Analytics & Registers', module: 'reports', subTab: 'stock', description: '8 comprehensive operational and financial ERP reports' },
  { tcode: 'SNRO', title: 'Number Range Configuration', module: 'system', subTab: 'snro', description: 'Configure document number ranges across all modules' },
  { tcode: 'SU01', title: 'User & Role Maintenance', module: 'system', subTab: 'su01', description: 'Manage ERP users and role-based access control' },
  { tcode: 'AUT10', title: 'System Audit Trail', module: 'system', subTab: 'aut10', description: 'Inspect immutable transaction and security logs' },
];
