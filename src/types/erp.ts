export type ErpRole = 'ADMIN' | 'BUYER' | 'APPROVER' | 'WAREHOUSE' | 'AP_CLERK' | 'FINANCE';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: ErpRole;
}

export interface CompanyCode {
  code: string;
  name: string;
  city: string;
  country: string;
  currency: string;
  fiscal_year_variant: string;
}

export interface Plant {
  code: string;
  name: string;
  company_code: string;
  company_name?: string;
  city: string;
  country: string;
}

export interface StorageLocation {
  id: number;
  plant_code: string;
  plant_name?: string;
  code: string;
  name: string;
}

export interface PurchasingOrg {
  code: string;
  name: string;
  company_code: string;
  company_name?: string;
}

export interface PurchasingGroup {
  code: string;
  name: string;
  buyer_name: string;
  email: string;
  phone: string;
}

export interface Vendor {
  code: string;
  name: string;
  company_code: string;
  purchasing_org_code: string;
  tax_id: string;
  gst_rate: number;
  payment_terms: string;
  currency: string;
  reconciliation_account: string;
  street: string;
  city: string;
  country: string;
  is_blocked: number;
  open_payable?: number;
}

export interface Material {
  code: string;
  description: string;
  material_type: 'ROH' | 'HALB' | 'FERT' | 'HAWA' | 'NLAG';
  material_group: string;
  base_uom: string;
  valuation_class: string;
  price_control: 'V' | 'S';
  standard_price: number;
  moving_avg_price: number;
  tax_code: string;
  is_blocked: number;
  total_unrestricted?: number;
  total_quality?: number;
  total_blocked?: number;
  total_value?: number;
}

export interface MaterialStockRow {
  id: number;
  material_code: string;
  material_description: string;
  material_type: string;
  base_uom: string;
  valuation_class: string;
  price_control: string;
  moving_avg_price: number;
  standard_price: number;
  material_blocked: number;
  plant_code: string;
  plant_name: string;
  storage_location_id: number;
  sloc_code: string;
  sloc_name: string;
  purchasing_group_code: string;
  purchasing_group_name: string;
  reorder_point: number;
  safety_stock: number;
  stock_unrestricted: number;
  stock_quality: number;
  stock_blocked: number;
  stock_value: number;
}

export interface PurchaseRequisition {
  id: number;
  pr_number: string;
  doc_date: string;
  requester_name: string;
  purchasing_group_code: string;
  purchasing_group_name: string;
  plant_code: string;
  plant_name: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CONVERTED' | 'CANCELLED';
  approved_by?: string;
  approved_at?: string;
  notes: string;
  items: Array<{
    id: number;
    item_no: number;
    material_code: string;
    material_description: string;
    plant_code: string;
    storage_location_id: number;
    sloc_code: string;
    quantity: number;
    uom: string;
    estimated_price: number;
    delivery_date: string;
    ordered_qty: number;
    status: string;
  }>;
}

export interface PurchaseOrder {
  id: number;
  po_number: string;
  vendor_code: string;
  vendor_name: string;
  vendor_gst_rate: number;
  payment_terms: string;
  company_code: string;
  purchasing_org_code: string;
  purchasing_group_code: string;
  doc_date: string;
  pr_number?: string;
  rfq_number?: string;
  agreement_number?: string;
  currency: string;
  total_net_value: number;
  total_tax_value: number;
  total_gross_value: number;
  release_status: 'PENDING_RELEASE' | 'RELEASED' | 'REJECTED' | 'CANCELLED';
  status: 'OPEN' | 'PARTIALLY_RECEIVED' | 'FULLY_RECEIVED' | 'INVOICED' | 'PAID' | 'CANCELLED';
  released_by?: string;
  released_at?: string;
  items: Array<{
    id: number;
    item_no: number;
    material_code: string;
    material_description: string;
    plant_code: string;
    plant_name: string;
    storage_location_id: number;
    sloc_code: string;
    sloc_name: string;
    quantity: number;
    uom: string;
    net_price: number;
    tax_rate: number;
    received_qty: number;
    invoiced_qty: number;
    delivery_date: string;
    gr_based_iv: number;
    status: string;
  }>;
}

export interface SupplierInvoice {
  id: number;
  invoice_doc_number: string;
  vendor_invoice_ref: string;
  doc_type: 'INVOICE' | 'CREDIT_MEMO' | 'DEBIT_MEMO';
  vendor_code: string;
  vendor_name: string;
  po_id: number | null;
  po_number?: string;
  invoice_date: string;
  posting_date: string;
  due_date: string;
  net_amount: number;
  tax_amount: number;
  gross_amount: number;
  paid_amount: number;
  three_way_match_status: 'MATCHED' | 'PRICE_VARIANCE' | 'QTY_VARIANCE' | 'NO_GR' | 'MANUAL';
  status: 'DRAFT' | 'BLOCKED' | 'POSTED' | 'PARTIALLY_PAID' | 'PAID' | 'REVERSED';
  block_reason: string;
  items: Array<{
    id: number;
    item_no: number;
    material_code: string;
    material_description: string;
    quantity: number;
    unit_price: number;
    net_amount: number;
    tax_rate: number;
    tax_amount: number;
    po_qty: number;
    gr_qty: number;
    po_price: number;
    variance_amount: number;
  }>;
}

export interface DashboardData {
  kpis: {
    totalPos: number;
    pendingPrs: number;
    openPos: number;
    pendingPoReleases: number;
    totalInventoryValue: number;
    goodsReceipts: number;
    pendingInvoices: number;
    blockedInvoices: number;
    vendorOutstanding: number;
    completedPayments: number;
    totalPaidAmount: number;
  };
  approvals: {
    prsAwaiting: Array<{ id: number; pr_number: string; requester_name: string; doc_date: string; plant_code: string; notes: string }>;
    posAwaiting: Array<{ id: number; po_number: string; vendor_name: string; doc_date: string; total_gross_value: number }>;
    blockedInvList: Array<{ id: number; invoice_doc_number: string; vendor_invoice_ref: string; vendor_name: string; gross_amount: number; block_reason: string }>;
  };
  recentAudit: Array<{ id: number; timestamp: string; username: string; tcode: string; action: string; entity_type: string; document_number: string | null }>;
}
