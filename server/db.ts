import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

const dataDir = process.env.VERCEL
  ? path.join('/tmp', 'meridian-erp')
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'meridian_erp.db');
export const db = new DatabaseSync(dbPath);

// Enforce relational integrity and concurrency
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initializeDatabase(): void {
  db.exec(`
    -- Users & Security
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'BUYER', 'APPROVER', 'WAREHOUSE', 'AP_CLERK', 'FINANCE')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Configurable Number Ranges (SNRO)
    CREATE TABLE IF NOT EXISTS number_ranges (
      object_code TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      prefix TEXT NOT NULL DEFAULT '',
      current_number INTEGER NOT NULL,
      min_number INTEGER NOT NULL,
      max_number INTEGER NOT NULL
    );

    -- Audit Logs (AUT10)
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now')),
      user_id INTEGER,
      username TEXT NOT NULL,
      tcode TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      document_number TEXT,
      details_json TEXT
    );

    -- General Ledger Accounts
    CREATE TABLE IF NOT EXISTS gl_accounts (
      account_code TEXT PRIMARY KEY,
      account_name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EXPENSE', 'CLEARING', 'TAX')),
      balance REAL NOT NULL DEFAULT 0
    );

    -- Automatic Account Determination (OBYC)
    CREATE TABLE IF NOT EXISTS account_determination (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      valuation_class TEXT NOT NULL,
      transaction_key TEXT NOT NULL CHECK (transaction_key IN ('BSX', 'WRX', 'KBS', 'VST', 'PRD', 'GBB', 'INV')),
      gl_account_code TEXT NOT NULL REFERENCES gl_accounts(account_code),
      UNIQUE (valuation_class, transaction_key)
    );

    -- Enterprise Structure (Module A)
    CREATE TABLE IF NOT EXISTS company_codes (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      fiscal_year_variant TEXT NOT NULL DEFAULT 'K4'
    );

    CREATE TABLE IF NOT EXISTS plants (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company_code TEXT NOT NULL REFERENCES company_codes(code),
      city TEXT NOT NULL,
      country TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS storage_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_code TEXT NOT NULL REFERENCES plants(code),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      UNIQUE (plant_code, code)
    );

    CREATE TABLE IF NOT EXISTS purchasing_orgs (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company_code TEXT NOT NULL REFERENCES company_codes(code)
    );

    CREATE TABLE IF NOT EXISTS purchasing_org_plants (
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      PRIMARY KEY (purchasing_org_code, plant_code)
    );

    CREATE TABLE IF NOT EXISTS purchasing_groups (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      buyer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendors (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company_code TEXT NOT NULL REFERENCES company_codes(code),
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      tax_id TEXT NOT NULL,
      gst_rate REAL NOT NULL DEFAULT 10.0,
      payment_terms TEXT NOT NULL DEFAULT 'NET30',
      currency TEXT NOT NULL DEFAULT 'USD',
      reconciliation_account TEXT NOT NULL REFERENCES gl_accounts(account_code),
      street TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Material Management (Module B)
    CREATE TABLE IF NOT EXISTS materials (
      code TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      material_type TEXT NOT NULL CHECK (material_type IN ('ROH', 'HALB', 'FERT', 'HAWA', 'NLAG')),
      material_group TEXT NOT NULL,
      base_uom TEXT NOT NULL,
      valuation_class TEXT NOT NULL,
      price_control TEXT NOT NULL CHECK (price_control IN ('V', 'S')) DEFAULT 'V',
      standard_price REAL NOT NULL DEFAULT 0,
      moving_avg_price REAL NOT NULL DEFAULT 0,
      tax_code TEXT NOT NULL DEFAULT 'V1',
      is_blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS material_plant_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      purchasing_group_code TEXT NOT NULL REFERENCES purchasing_groups(code),
      reorder_point REAL NOT NULL DEFAULT 0,
      safety_stock REAL NOT NULL DEFAULT 0,
      stock_unrestricted REAL NOT NULL DEFAULT 0,
      stock_quality REAL NOT NULL DEFAULT 0,
      stock_blocked REAL NOT NULL DEFAULT 0,
      stock_value REAL NOT NULL DEFAULT 0,
      UNIQUE (material_code, plant_code, storage_location_id)
    );

    CREATE TABLE IF NOT EXISTS batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_number TEXT NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      quantity REAL NOT NULL DEFAULT 0,
      manufacture_date TEXT,
      expiry_date TEXT,
      UNIQUE (batch_number, material_code, plant_code, storage_location_id)
    );

    -- Procurement Management (Module C)
    CREATE TABLE IF NOT EXISTS purchase_requisitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pr_number TEXT NOT NULL UNIQUE,
      doc_date TEXT NOT NULL,
      requester_id INTEGER REFERENCES users(id),
      requester_name TEXT NOT NULL,
      purchasing_group_code TEXT NOT NULL REFERENCES purchasing_groups(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      status TEXT NOT NULL CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONVERTED', 'CANCELLED')) DEFAULT 'PENDING_APPROVAL',
      approved_by TEXT,
      approved_at TEXT,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pr_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pr_id INTEGER NOT NULL REFERENCES purchase_requisitions(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      quantity REAL NOT NULL,
      uom TEXT NOT NULL,
      estimated_price REAL NOT NULL,
      delivery_date TEXT NOT NULL,
      ordered_qty REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'OPEN'
    );

    CREATE TABLE IF NOT EXISTS rfqs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rfq_number TEXT NOT NULL UNIQUE,
      pr_id INTEGER REFERENCES purchase_requisitions(id),
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      purchasing_group_code TEXT NOT NULL REFERENCES purchasing_groups(code),
      deadline_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('OPEN', 'QUOTED', 'AWARDED', 'CLOSED')) DEFAULT 'OPEN',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rfq_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      quantity REAL NOT NULL,
      uom TEXT NOT NULL,
      target_price REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rfq_vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      quotation_status TEXT NOT NULL CHECK (quotation_status IN ('PENDING', 'SUBMITTED', 'REJECTED', 'AWARDED')) DEFAULT 'PENDING',
      quoted_date TEXT,
      valid_until TEXT,
      total_quoted_value REAL NOT NULL DEFAULT 0,
      UNIQUE (rfq_id, vendor_code)
    );

    CREATE TABLE IF NOT EXISTS rfq_quotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rfq_vendor_id INTEGER NOT NULL REFERENCES rfq_vendors(id) ON DELETE CASCADE,
      rfq_item_id INTEGER NOT NULL REFERENCES rfq_items(id) ON DELETE CASCADE,
      quoted_price REAL NOT NULL,
      lead_time_days INTEGER NOT NULL DEFAULT 7,
      remarks TEXT DEFAULT '',
      UNIQUE (rfq_vendor_id, rfq_item_id)
    );

    CREATE TABLE IF NOT EXISTS purchase_info_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pir_number TEXT NOT NULL UNIQUE,
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      material_code TEXT NOT NULL REFERENCES materials(code),
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      net_price REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      planned_delivery_days INTEGER NOT NULL DEFAULT 7,
      min_order_qty REAL NOT NULL DEFAULT 1,
      tax_code TEXT NOT NULL DEFAULT 'V1',
      UNIQUE (vendor_code, material_code, purchasing_org_code, plant_code)
    );

    CREATE TABLE IF NOT EXISTS source_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      valid_from TEXT NOT NULL,
      valid_to TEXT NOT NULL,
      is_fixed INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      pir_id INTEGER REFERENCES purchase_info_records(id)
    );

    CREATE TABLE IF NOT EXISTS outline_agreements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agreement_number TEXT NOT NULL UNIQUE,
      agreement_type TEXT NOT NULL CHECK (agreement_type IN ('CONTRACT', 'SCHEDULING_AGREEMENT')),
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      purchasing_group_code TEXT NOT NULL REFERENCES purchasing_groups(code),
      valid_from TEXT NOT NULL,
      valid_to TEXT NOT NULL,
      target_value REAL NOT NULL DEFAULT 0,
      released_value REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'EXPIRED', 'CLOSED')) DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS outline_agreement_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agreement_id INTEGER NOT NULL REFERENCES outline_agreements(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      target_qty REAL NOT NULL,
      released_qty REAL NOT NULL DEFAULT 0,
      net_price REAL NOT NULL,
      uom TEXT NOT NULL,
      schedule_date TEXT
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT NOT NULL UNIQUE,
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      company_code TEXT NOT NULL REFERENCES company_codes(code),
      purchasing_org_code TEXT NOT NULL REFERENCES purchasing_orgs(code),
      purchasing_group_code TEXT NOT NULL REFERENCES purchasing_groups(code),
      doc_date TEXT NOT NULL,
      pr_id INTEGER REFERENCES purchase_requisitions(id),
      rfq_id INTEGER REFERENCES rfqs(id),
      agreement_id INTEGER REFERENCES outline_agreements(id),
      currency TEXT NOT NULL DEFAULT 'USD',
      total_net_value REAL NOT NULL DEFAULT 0,
      total_tax_value REAL NOT NULL DEFAULT 0,
      total_gross_value REAL NOT NULL DEFAULT 0,
      release_status TEXT NOT NULL CHECK (release_status IN ('PENDING_RELEASE', 'RELEASED', 'REJECTED', 'CANCELLED')) DEFAULT 'PENDING_RELEASE',
      status TEXT NOT NULL CHECK (status IN ('OPEN', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'INVOICED', 'PAID', 'CANCELLED')) DEFAULT 'OPEN',
      released_by TEXT,
      released_at TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS po_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      pr_item_id INTEGER REFERENCES pr_items(id),
      quantity REAL NOT NULL,
      uom TEXT NOT NULL,
      net_price REAL NOT NULL,
      tax_rate REAL NOT NULL DEFAULT 10.0,
      received_qty REAL NOT NULL DEFAULT 0,
      invoiced_qty REAL NOT NULL DEFAULT 0,
      delivery_date TEXT NOT NULL,
      gr_based_iv INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'OPEN'
    );

    -- Inventory Management (Module D)
    CREATE TABLE IF NOT EXISTS material_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mat_doc_number TEXT NOT NULL UNIQUE,
      doc_year INTEGER NOT NULL,
      posting_date TEXT NOT NULL,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('101', '102', '122', '201', '261', '301', '311', '561', '701', '702')),
      po_id INTEGER REFERENCES purchase_orders(id),
      reservation_id INTEGER,
      reference_doc TEXT DEFAULT '',
      reversed_doc_id INTEGER REFERENCES material_documents(id),
      is_reversed INTEGER NOT NULL DEFAULT 0,
      header_text TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS material_document_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mat_doc_id INTEGER NOT NULL REFERENCES material_documents(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      dest_plant_code TEXT REFERENCES plants(code),
      dest_storage_location_id INTEGER REFERENCES storage_locations(id),
      po_item_id INTEGER REFERENCES po_items(id),
      batch_number TEXT DEFAULT '',
      quantity REAL NOT NULL,
      uom TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      debit_credit TEXT NOT NULL CHECK (debit_credit IN ('S', 'H')),
      stock_type TEXT NOT NULL CHECK (stock_type IN ('UNRESTRICTED', 'QUALITY', 'BLOCKED')) DEFAULT 'UNRESTRICTED'
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_number TEXT NOT NULL UNIQUE,
      material_code TEXT NOT NULL REFERENCES materials(code),
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      cost_center TEXT NOT NULL,
      quantity REAL NOT NULL,
      issued_qty REAL NOT NULL DEFAULT 0,
      required_date TEXT NOT NULL,
      movement_type TEXT NOT NULL DEFAULT '201',
      status TEXT NOT NULL CHECK (status IN ('OPEN', 'PARTIAL', 'COMPLETED', 'CANCELLED')) DEFAULT 'OPEN',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS physical_inventory_docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pi_doc_number TEXT NOT NULL UNIQUE,
      plant_code TEXT NOT NULL REFERENCES plants(code),
      storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      count_date TEXT NOT NULL,
      is_cycle_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('CREATED', 'COUNTED', 'POSTED')) DEFAULT 'CREATED',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS physical_inventory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pi_doc_id INTEGER NOT NULL REFERENCES physical_inventory_docs(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      material_code TEXT NOT NULL REFERENCES materials(code),
      book_qty REAL NOT NULL,
      counted_qty REAL,
      variance_qty REAL NOT NULL DEFAULT 0,
      variance_value REAL NOT NULL DEFAULT 0,
      is_recounted INTEGER NOT NULL DEFAULT 0
    );

    -- Invoice Management (Module E)
    CREATE TABLE IF NOT EXISTS supplier_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_doc_number TEXT NOT NULL UNIQUE,
      vendor_invoice_ref TEXT NOT NULL,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('INVOICE', 'CREDIT_MEMO', 'DEBIT_MEMO')) DEFAULT 'INVOICE',
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      company_code TEXT NOT NULL REFERENCES company_codes(code),
      po_id INTEGER REFERENCES purchase_orders(id),
      invoice_date TEXT NOT NULL,
      posting_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      net_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      gross_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      three_way_match_status TEXT NOT NULL CHECK (three_way_match_status IN ('MATCHED', 'PRICE_VARIANCE', 'QTY_VARIANCE', 'NO_GR', 'MANUAL')) DEFAULT 'MATCHED',
      status TEXT NOT NULL CHECK (status IN ('DRAFT', 'BLOCKED', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'REVERSED')) DEFAULT 'POSTED',
      block_reason TEXT DEFAULT '',
      reversed_doc_id INTEGER REFERENCES supplier_invoices(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supplier_invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES supplier_invoices(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      po_item_id INTEGER REFERENCES po_items(id),
      mat_doc_item_id INTEGER REFERENCES material_document_items(id),
      material_code TEXT NOT NULL REFERENCES materials(code),
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      net_amount REAL NOT NULL,
      tax_rate REAL NOT NULL DEFAULT 10.0,
      tax_amount REAL NOT NULL,
      po_qty REAL NOT NULL DEFAULT 0,
      gr_qty REAL NOT NULL DEFAULT 0,
      po_price REAL NOT NULL DEFAULT 0,
      variance_amount REAL NOT NULL DEFAULT 0
    );

    -- Financial Accounting (Module F)
    CREATE TABLE IF NOT EXISTS accounting_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      acc_doc_number TEXT NOT NULL UNIQUE,
      company_code TEXT NOT NULL REFERENCES company_codes(code),
      fiscal_year INTEGER NOT NULL,
      posting_date TEXT NOT NULL,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('WE', 'RE', 'KZ', 'WA', 'WI', 'AB')),
      reference_doc_type TEXT NOT NULL,
      reference_doc_number TEXT NOT NULL,
      header_text TEXT DEFAULT '',
      reversed_doc_id INTEGER REFERENCES accounting_documents(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounting_document_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      acc_doc_id INTEGER NOT NULL REFERENCES accounting_documents(id) ON DELETE CASCADE,
      line_no INTEGER NOT NULL,
      gl_account_code TEXT NOT NULL REFERENCES gl_accounts(account_code),
      vendor_code TEXT REFERENCES vendors(code),
      debit_credit TEXT NOT NULL CHECK (debit_credit IN ('D', 'C')),
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      item_text TEXT DEFAULT '',
      clearing_status TEXT NOT NULL CHECK (clearing_status IN ('OPEN', 'CLEARED')) DEFAULT 'OPEN'
    );

    CREATE TABLE IF NOT EXISTS vendor_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_doc_number TEXT NOT NULL UNIQUE,
      company_code TEXT NOT NULL REFERENCES company_codes(code),
      vendor_code TEXT NOT NULL REFERENCES vendors(code),
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('WIRE', 'ACH', 'CHECK')) DEFAULT 'ACH',
      bank_account_code TEXT NOT NULL REFERENCES gl_accounts(account_code),
      total_amount REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('POSTED', 'REVERSED')) DEFAULT 'POSTED',
      acc_doc_id INTEGER REFERENCES accounting_documents(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES vendor_payments(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES supplier_invoices(id),
      allocated_amount REAL NOT NULL
    );

    -- Document Flow Tracker
    CREATE TABLE IF NOT EXISTS document_flow (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      root_doc_type TEXT NOT NULL,
      root_doc_number TEXT NOT NULL,
      preceding_doc_type TEXT NOT NULL,
      preceding_doc_number TEXT NOT NULL,
      succeeding_doc_type TEXT NOT NULL,
      succeeding_doc_number TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData();
}

function seedInitialData(): void {
  const existingCompanies = db.prepare('SELECT COUNT(*) as cnt FROM company_codes').get() as { cnt: number };
  if (existingCompanies.cnt > 0) {
    return;
  }

  db.exec('BEGIN IMMEDIATE;');
  try {
    // 1. Number Ranges
    const nrStmt = db.prepare(
      'INSERT INTO number_ranges (object_code, description, prefix, current_number, min_number, max_number) VALUES (?, ?, ?, ?, ?, ?)'
    );
    nrStmt.run('PR', 'Purchase Requisition', 'PR', 10000002, 10000000, 19999999);
    nrStmt.run('RFQ', 'Request for Quotation', 'RFQ', 60000001, 60000000, 69999999);
    nrStmt.run('PIR', 'Purchase Info Record', 'PIR', 53000002, 53000000, 53999999);
    nrStmt.run('OA', 'Outline Agreement', 'OA', 46000001, 46000000, 46999999);
    nrStmt.run('PO', 'Purchase Order', 'PO', 45000002, 45000000, 49999999);
    nrStmt.run('MATDOC', 'Material Document', 'MD', 50000001, 50000000, 59999999);
    nrStmt.run('RES', 'Material Reservation', 'RS', 10001, 10000, 99999);
    nrStmt.run('PID', 'Physical Inventory Doc', 'PI', 70000001, 70000000, 70999999);
    nrStmt.run('INV', 'Supplier Invoice Doc', 'IV', 51000001, 51000000, 51999999);
    nrStmt.run('ACCDOC', 'Accounting Document', 'AC', 19000003, 19000000, 19999999);
    nrStmt.run('PAY', 'Vendor Payment Doc', 'PY', 20000001, 20000000, 20999999);

    // 2. GL Accounts (Seeded with realistic balances matching seeded transactions)
    const glStmt = db.prepare(
      'INSERT INTO gl_accounts (account_code, account_name, account_type, balance) VALUES (?, ?, ?, ?)'
    );
    glStmt.run('113100', 'Bank Outgoing Clearing', 'ASSET', 250000.0);
    glStmt.run('140000', 'Raw Materials Inventory', 'ASSET', 142500.0);
    glStmt.run('140500', 'Trading & Finished Inventory', 'ASSET', 64000.0);
    glStmt.run('154000', 'Input GST / VAT Receivable', 'TAX', 1200.0);
    glStmt.run('191100', 'GR/IR Clearing Account', 'CLEARING', 0.0);
    glStmt.run('210000', 'Accounts Payable - Vendors', 'LIABILITY', 0.0);
    glStmt.run('400000', 'Material Consumption / COGS', 'EXPENSE', 0.0);
    glStmt.run('520000', 'Purchase Price Variance', 'EXPENSE', 0.0);
    glStmt.run('530000', 'Inventory Adjustment / Gain-Loss', 'EXPENSE', 0.0);

    // 3. Automatic Account Determination
    const adStmt = db.prepare(
      'INSERT INTO account_determination (valuation_class, transaction_key, gl_account_code) VALUES (?, ?, ?)'
    );
    for (const [valClass, bsxAcc] of [
      ['3000', '140000'],
      ['3100', '140500'],
      ['7920', '140500'],
    ]) {
      adStmt.run(valClass, 'BSX', bsxAcc);
      adStmt.run(valClass, 'WRX', '191100');
      adStmt.run(valClass, 'KBS', '210000');
      adStmt.run(valClass, 'VST', '154000');
      adStmt.run(valClass, 'PRD', '520000');
      adStmt.run(valClass, 'GBB', '400000');
      adStmt.run(valClass, 'INV', '530000');
    }

    // 4. Enterprise Structure
    db.prepare(
      'INSERT INTO company_codes (code, name, city, country, currency, fiscal_year_variant) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('1000', 'Meridian Manufacturing Corp', 'Detroit', 'US', 'USD', 'K4');

    const plantStmt = db.prepare(
      'INSERT INTO plants (code, name, company_code, city, country) VALUES (?, ?, ?, ?, ?)'
    );
    plantStmt.run('1000', 'Detroit Assembly Plant', '1000', 'Detroit', 'US');
    plantStmt.run('2000', 'Austin Distribution Hub', '1000', 'Austin', 'US');

    const slocStmt = db.prepare(
      'INSERT INTO storage_locations (plant_code, code, name) VALUES (?, ?, ?)'
    );
    slocStmt.run('1000', '0001', 'Raw Material Warehouse');
    slocStmt.run('1000', '0002', 'Assembly Line Staging');
    slocStmt.run('1000', '0003', 'Quality Inspection Hold');
    slocStmt.run('2000', '0001', 'Austin Central Warehouse');

    db.prepare('INSERT INTO purchasing_orgs (code, name, company_code) VALUES (?, ?, ?)').run(
      '1000',
      'Meridian Central Procurement',
      '1000'
    );
    db.prepare('INSERT INTO purchasing_org_plants (purchasing_org_code, plant_code) VALUES (?, ?)').run(
      '1000',
      '1000'
    );
    db.prepare('INSERT INTO purchasing_org_plants (purchasing_org_code, plant_code) VALUES (?, ?)').run(
      '1000',
      '2000'
    );

    const pgStmt = db.prepare(
      'INSERT INTO purchasing_groups (code, name, buyer_name, email, phone) VALUES (?, ?, ?, ?, ?)'
    );
    pgStmt.run('001', 'Metals & Castings', 'Elena Vance', 'elena.vance@meridian-erp.local', '+1-313-555-0141');
    pgStmt.run('002', 'Electronics & Sensors', 'Marcus Chen', 'marcus.chen@meridian-erp.local', '+1-313-555-0142');
    pgStmt.run('003', 'Packaging & MRO', 'Priya Nair', 'priya.nair@meridian-erp.local', '+1-512-555-0188');

    // 5. Vendors
    const vendorStmt = db.prepare(
      `INSERT INTO vendors (code, name, company_code, purchasing_org_code, tax_id, gst_rate, payment_terms, currency, reconciliation_account, street, city, country)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    vendorStmt.run(
      'V1001',
      'Great Lakes Alloy Works',
      '1000',
      '1000',
      'US-38-4920192',
      10.0,
      'NET30',
      'USD',
      '210000',
      '420 Foundry Blvd',
      'Cleveland',
      'US'
    );
    vendorStmt.run(
      'V1002',
      'Apex Precision Bearings',
      '1000',
      '1000',
      'US-47-8812034',
      10.0,
      'NET45',
      'USD',
      '210000',
      '1850 Bearing Way',
      'Chicago',
      'US'
    );
    vendorStmt.run(
      'V1003',
      'Nordik Control Systems',
      '1000',
      '1000',
      'US-91-7723410',
      12.0,
      'NET30',
      'USD',
      '210000',
      '900 Silicon Ridge',
      'Austin',
      'US'
    );
    vendorStmt.run(
      'V1004',
      'TriState Industrial Packaging',
      '1000',
      '1000',
      'US-22-5501843',
      8.0,
      'NET15',
      'USD',
      '210000',
      '75 Freight Ave',
      'Toledo',
      'US'
    );

    // 6. Materials
    const matStmt = db.prepare(
      `INSERT INTO materials (code, description, material_type, material_group, base_uom, valuation_class, price_control, standard_price, moving_avg_price, tax_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    matStmt.run('MAT-1001', '6061-T6 Billet Aluminum Bar (2m)', 'ROH', 'METALS', 'EA', '3000', 'V', 120.0, 120.0, 'V1');
    matStmt.run('MAT-1002', 'Sealed Ball Bearing 6205-2RS', 'ROH', 'BEARINGS', 'EA', '3000', 'V', 24.5, 24.5, 'V1');
    matStmt.run('MAT-1003', 'Industrial PLC Control Module X4', 'HALB', 'ELECTRONICS', 'EA', '3000', 'V', 480.0, 480.0, 'V1');
    matStmt.run('MAT-2001', 'Heavy-Duty Corrugated Shipping Crate', 'HAWA', 'PACKAGING', 'EA', '3100', 'V', 18.0, 18.0, 'V1');
    matStmt.run('MAT-3001', 'Hydraulic Actuator Assembly H20', 'FERT', 'ASSEMBLIES', 'EA', '7920', 'S', 950.0, 950.0, 'V1');

    // Storage location IDs: 1 = 1000/0001, 2 = 1000/0002, 3 = 1000/0003, 4 = 2000/0001
    const mpdStmt = db.prepare(
      `INSERT INTO material_plant_data (material_code, plant_code, storage_location_id, purchasing_group_code, reorder_point, safety_stock, stock_unrestricted, stock_quality, stock_blocked, stock_value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    mpdStmt.run('MAT-1001', '1000', 1, '001', 150, 50, 500, 0, 0, 60000.0);
    mpdStmt.run('MAT-1002', '1000', 1, '001', 300, 100, 1000, 0, 0, 24500.0);
    mpdStmt.run('MAT-1003', '1000', 1, '002', 40, 15, 120, 0, 0, 57600.0);
    mpdStmt.run('MAT-1003', '1000', 2, '002', 10, 5, 0, 0, 0, 0.0);
    mpdStmt.run('MAT-2001', '2000', 4, '003', 200, 50, 1000, 0, 0, 18000.0);
    mpdStmt.run('MAT-3001', '1000', 2, '001', 20, 10, 48, 0, 0, 45600.0);
    // Note: total initial raw stock value = 60000 + 24500 + 57600 + 400 (from GR below) = 142500

    db.prepare(
      `INSERT INTO batches (batch_number, material_code, plant_code, storage_location_id, quantity, manufacture_date, expiry_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('B-2026-001', 'MAT-1001', '1000', 1, 500, '2026-10-01', '2029-10-01');

    // 7. Purchase Info Records & Source List
    const pirStmt = db.prepare(
      `INSERT INTO purchase_info_records (pir_number, vendor_code, material_code, purchasing_org_code, plant_code, net_price, currency, planned_delivery_days, min_order_qty, tax_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    pirStmt.run('PIR53000001', 'V1001', 'MAT-1001', '1000', '1000', 120.0, 'USD', 5, 25, 'V1');
    pirStmt.run('PIR53000002', 'V1002', 'MAT-1002', '1000', '1000', 24.5, 'USD', 3, 50, 'V1');

    db.prepare(
      `INSERT INTO source_list (material_code, plant_code, vendor_code, purchasing_org_code, valid_from, valid_to, is_fixed, is_blocked, pir_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('MAT-1001', '1000', 'V1001', '1000', '2026-01-01', '2027-12-31', 1, 0, 1);

    // 8. Outline Agreement (Contract)
    db.prepare(
      `INSERT INTO outline_agreements (agreement_number, agreement_type, vendor_code, purchasing_org_code, purchasing_group_code, valid_from, valid_to, target_value, released_value, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('OA46000001', 'CONTRACT', 'V1001', '1000', '001', '2026-01-01', '2026-12-31', 120000.0, 12000.0, 'ACTIVE');
    db.prepare(
      `INSERT INTO outline_agreement_items (agreement_id, item_no, material_code, plant_code, target_qty, released_qty, net_price, uom)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 10, 'MAT-1001', '1000', 1000, 100, 120.0, 'EA');

    // 9. Complete Sample P2P Cycle #1 (PR10000001 -> PO45000001 -> MD50000001 -> IV51000001 -> PY20000001)
    db.prepare(
      `INSERT INTO purchase_requisitions (pr_number, doc_date, requester_name, purchasing_group_code, plant_code, status, approved_by, approved_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('PR10000001', '2026-11-10', 'Elena Vance', '001', '1000', 'CONVERTED', 'System Approver', '2026-11-10', 'Q4 Aluminum Billet Replenishment');
    db.prepare(
      `INSERT INTO pr_items (pr_id, item_no, material_code, plant_code, storage_location_id, quantity, uom, estimated_price, delivery_date, ordered_qty, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 10, 'MAT-1001', '1000', 1, 100, 'EA', 120.0, '2026-11-20', 100, 'ORDERED');

    // Pending PR #2 ready for approval / PO conversion
    db.prepare(
      `INSERT INTO purchase_requisitions (pr_number, doc_date, requester_name, purchasing_group_code, plant_code, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('PR10000002', '2026-11-28', 'Marcus Chen', '002', '1000', 'PENDING_APPROVAL', 'PLC Control Modules for Line B Expansion');
    db.prepare(
      `INSERT INTO pr_items (pr_id, item_no, material_code, plant_code, storage_location_id, quantity, uom, estimated_price, delivery_date, ordered_qty, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(2, 10, 'MAT-1003', '1000', 1, 25, 'EA', 480.0, '2026-12-15', 0, 'OPEN');

    // Open RFQ ready for quotation comparison
    db.prepare(
      `INSERT INTO rfqs (rfq_number, pr_id, purchasing_org_code, purchasing_group_code, deadline_date, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run('RFQ60000001', 2, '1000', '002', '2026-12-08', 'QUOTED');
    db.prepare(
      `INSERT INTO rfq_items (rfq_id, item_no, material_code, plant_code, quantity, uom, target_price)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 10, 'MAT-1003', '1000', 25, 'EA', 480.0);
    db.prepare(
      `INSERT INTO rfq_vendors (rfq_id, vendor_code, quotation_status, quoted_date, valid_until, total_quoted_value)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(1, 'V1003', 'SUBMITTED', '2026-11-29', '2026-12-30', 11750.0);
    db.prepare(
      `INSERT INTO rfq_vendors (rfq_id, vendor_code, quotation_status, quoted_date, valid_until, total_quoted_value)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(1, 'V1002', 'SUBMITTED', '2026-11-30', '2026-12-30', 12250.0);
    db.prepare(
      `INSERT INTO rfq_quotations (rfq_vendor_id, rfq_item_id, quoted_price, lead_time_days, remarks)
       VALUES (?, ?, ?, ?, ?)`
    ).run(1, 1, 470.0, 5, 'Volume discount applied');
    db.prepare(
      `INSERT INTO rfq_quotations (rfq_vendor_id, rfq_item_id, quoted_price, lead_time_days, remarks)
       VALUES (?, ?, ?, ?, ?)`
    ).run(2, 1, 490.0, 7, 'Standard lead time');

    // PO #1 (Completed & Paid)
    db.prepare(
      `INSERT INTO purchase_orders (po_number, vendor_code, company_code, purchasing_org_code, purchasing_group_code, doc_date, pr_id, agreement_id, currency, total_net_value, total_tax_value, total_gross_value, release_status, status, released_by, released_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('PO45000001', 'V1001', '1000', '1000', '001', '2026-11-11', 1, 1, 'USD', 12000.0, 1200.0, 13200.0, 'RELEASED', 'PAID', 'System Approver', '2026-11-11');
    db.prepare(
      `INSERT INTO po_items (po_id, item_no, material_code, plant_code, storage_location_id, pr_item_id, quantity, uom, net_price, tax_rate, received_qty, invoiced_qty, delivery_date, gr_based_iv, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 10, 'MAT-1001', '1000', 1, 1, 100, 'EA', 120.0, 10.0, 100, 100, '2026-11-20', 1, 'CLOSED');

    // PO #2 (Open & Released — ready for MIGO Goods Receipt)
    db.prepare(
      `INSERT INTO purchase_orders (po_number, vendor_code, company_code, purchasing_org_code, purchasing_group_code, doc_date, currency, total_net_value, total_tax_value, total_gross_value, release_status, status, released_by, released_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('PO45000002', 'V1002', '1000', '1000', '001', '2026-11-25', 'USD', 4900.0, 490.0, 5390.0, 'RELEASED', 'OPEN', 'System Approver', '2026-11-25');
    db.prepare(
      `INSERT INTO po_items (po_id, item_no, material_code, plant_code, storage_location_id, quantity, uom, net_price, tax_rate, received_qty, invoiced_qty, delivery_date, gr_based_iv, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(2, 10, 'MAT-1002', '1000', 1, 200, 'EA', 24.5, 10.0, 0, 0, '2026-12-05', 1, 'OPEN');

    // Material Doc for PO #1
    db.prepare(
      `INSERT INTO material_documents (mat_doc_number, doc_year, posting_date, movement_type, po_id, reference_doc, header_text)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('MD50000001', 2026, '2026-11-18', '101', 1, 'PO45000001', 'GR against PO45000001');
    db.prepare(
      `INSERT INTO material_document_items (mat_doc_id, item_no, material_code, plant_code, storage_location_id, po_item_id, batch_number, quantity, uom, amount, debit_credit, stock_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 10, 'MAT-1001', '1000', 1, 1, 'B-2026-001', 100, 'EA', 12000.0, 'S', 'UNRESTRICTED');

    // Accounting Doc #1 (WE - Goods Receipt for PO #1)
    db.prepare(
      `INSERT INTO accounting_documents (acc_doc_number, company_code, fiscal_year, posting_date, doc_type, reference_doc_type, reference_doc_number, header_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('AC19000001', '1000', 2026, '2026-11-18', 'WE', 'MATDOC', 'MD50000001', 'GR Inventory & GR/IR Posting');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 1, '140000', 'D', 12000.0, 'USD', 'BSX Raw Material Inventory', 'OPEN');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 2, '191100', 'C', 12000.0, 'USD', 'WRX GR/IR Clearing', 'CLEARED');

    // Supplier Invoice #1 (Three-Way Matched & Paid)
    db.prepare(
      `INSERT INTO supplier_invoices (invoice_doc_number, vendor_invoice_ref, doc_type, vendor_code, company_code, po_id, invoice_date, posting_date, due_date, net_amount, tax_amount, gross_amount, paid_amount, three_way_match_status, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('IV51000001', 'GLA-2026-8812', 'INVOICE', 'V1001', '1000', 1, '2026-11-19', '2026-11-19', '2026-12-19', 12000.0, 1200.0, 13200.0, 13200.0, 'MATCHED', 'PAID');
    db.prepare(
      `INSERT INTO supplier_invoice_items (invoice_id, item_no, po_item_id, mat_doc_item_id, material_code, quantity, unit_price, net_amount, tax_rate, tax_amount, po_qty, gr_qty, po_price, variance_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(1, 10, 1, 1, 'MAT-1001', 100, 120.0, 12000.0, 10.0, 1200.0, 100, 100, 120.0, 0.0);

    // Accounting Doc #2 (RE - Vendor Invoice)
    db.prepare(
      `INSERT INTO accounting_documents (acc_doc_number, company_code, fiscal_year, posting_date, doc_type, reference_doc_type, reference_doc_number, header_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('AC19000002', '1000', 2026, '2026-11-19', 'RE', 'INVOICE', 'IV51000001', 'Vendor Invoice Verification Posting');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(2, 1, '191100', 'D', 12000.0, 'USD', 'WRX GR/IR Clearing', 'CLEARED');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(2, 2, '154000', 'D', 1200.0, 'USD', 'VST Input GST Receivable', 'OPEN');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, vendor_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(2, 3, '210000', 'V1001', 'C', 13200.0, 'USD', 'KBS Vendor Liability V1001', 'CLEARED');

    // Vendor Payment #1
    db.prepare(
      `INSERT INTO accounting_documents (acc_doc_number, company_code, fiscal_year, posting_date, doc_type, reference_doc_type, reference_doc_number, header_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('AC19000003', '1000', 2026, '2026-11-22', 'KZ', 'PAYMENT', 'PY20000001', 'Outgoing Vendor Payment V1001');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, vendor_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(3, 1, '210000', 'V1001', 'D', 13200.0, 'USD', 'Clear Vendor Liability V1001', 'CLEARED');
    db.prepare(
      `INSERT INTO accounting_document_items (acc_doc_id, line_no, gl_account_code, debit_credit, amount, currency, item_text, clearing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(3, 2, '113100', 'C', 13200.0, 'USD', 'Bank Outgoing Clearing', 'OPEN');

    db.prepare(
      `INSERT INTO vendor_payments (payment_doc_number, company_code, vendor_code, payment_date, payment_method, bank_account_code, total_amount, status, acc_doc_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('PY20000001', '1000', 'V1001', '2026-11-22', 'ACH', '113100', 13200.0, 'POSTED', 3);
    db.prepare(
      'INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount) VALUES (?, ?, ?)'
    ).run(1, 1, 13200.0);

    // Document Flow Links for Cycle #1
    const dfStmt = db.prepare(
      'INSERT INTO document_flow (root_doc_type, root_doc_number, preceding_doc_type, preceding_doc_number, succeeding_doc_type, succeeding_doc_number) VALUES (?, ?, ?, ?, ?, ?)'
    );
    dfStmt.run('PR', 'PR10000001', 'PR', 'PR10000001', 'PO', 'PO45000001');
    dfStmt.run('PR', 'PR10000001', 'PO', 'PO45000001', 'MATDOC', 'MD50000001');
    dfStmt.run('PR', 'PR10000001', 'MATDOC', 'MD50000001', 'ACCDOC', 'AC19000001');
    dfStmt.run('PR', 'PR10000001', 'PO', 'PO45000001', 'INVOICE', 'IV51000001');
    dfStmt.run('PR', 'PR10000001', 'INVOICE', 'IV51000001', 'ACCDOC', 'AC19000002');
    dfStmt.run('PR', 'PR10000001', 'INVOICE', 'IV51000001', 'PAYMENT', 'PY20000001');
    dfStmt.run('PR', 'PR10000001', 'PAYMENT', 'PY20000001', 'ACCDOC', 'AC19000003');
    dfStmt.run('PR', 'PR10000002', 'PR', 'PR10000002', 'RFQ', 'RFQ60000001');

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
