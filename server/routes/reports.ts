import { Router } from 'express';
import { db } from '../db.ts';
import { type AuthRequest, requireAuth, requireRole, recordAuditLog } from '../auth.ts';

const router = Router();
router.use(requireAuth);

// Executive ERP Dashboard KPIs & Pending Worklist
router.get('/dashboard', (_req, res) => {
  const totalPos = (db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders WHERE status != 'CANCELLED'`).get() as { cnt: number }).cnt;
  const pendingPrs = (db.prepare(`SELECT COUNT(*) as cnt FROM purchase_requisitions WHERE status = 'PENDING_APPROVAL'`).get() as { cnt: number }).cnt;
  const openPos = (db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders WHERE status IN ('OPEN', 'PARTIALLY_RECEIVED')`).get() as { cnt: number }).cnt;
  const pendingPoReleases = (db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders WHERE release_status = 'PENDING_RELEASE'`).get() as { cnt: number }).cnt;
  const totalInventoryValue = (db.prepare(`SELECT COALESCE(SUM(stock_value), 0) as val FROM material_plant_data`).get() as { val: number }).val;
  const goodsReceipts = (db.prepare(`SELECT COUNT(*) as cnt FROM material_documents WHERE movement_type = '101' AND is_reversed = 0`).get() as { cnt: number }).cnt;
  const pendingInvoices = (db.prepare(`SELECT COUNT(*) as cnt FROM supplier_invoices WHERE status IN ('POSTED', 'PARTIALLY_PAID')`).get() as { cnt: number }).cnt;
  const blockedInvoices = (db.prepare(`SELECT COUNT(*) as cnt FROM supplier_invoices WHERE status = 'BLOCKED'`).get() as { cnt: number }).cnt;
  const vendorOutstanding = (
    db.prepare(
      `SELECT COALESCE(SUM(gross_amount - paid_amount), 0) as val FROM supplier_invoices WHERE status IN ('POSTED', 'BLOCKED', 'PARTIALLY_PAID')`
    ).get() as { val: number }
  ).val;
  const completedPayments = (db.prepare(`SELECT COUNT(*) as cnt FROM vendor_payments WHERE status = 'POSTED'`).get() as { cnt: number }).cnt;
  const totalPaidAmount = (db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as val FROM vendor_payments WHERE status = 'POSTED'`).get() as { val: number }).val;

  // Pending Approvals Worklist
  const prsAwaiting = db
    .prepare(
      `SELECT id, pr_number, requester_name, doc_date, plant_code, notes FROM purchase_requisitions WHERE status = 'PENDING_APPROVAL' ORDER BY id DESC LIMIT 10`
    )
    .all();
  const posAwaiting = db
    .prepare(
      `SELECT po.id, po.po_number, v.name as vendor_name, po.doc_date, po.total_gross_value FROM purchase_orders po JOIN vendors v ON v.code = po.vendor_code WHERE po.release_status = 'PENDING_RELEASE' ORDER BY po.id DESC LIMIT 10`
    )
    .all();
  const blockedInvList = db
    .prepare(
      `SELECT si.id, si.invoice_doc_number, si.vendor_invoice_ref, v.name as vendor_name, si.gross_amount, si.block_reason FROM supplier_invoices si JOIN vendors v ON v.code = si.vendor_code WHERE si.status = 'BLOCKED' ORDER BY si.id DESC LIMIT 10`
    )
    .all();

  const recentAudit = db
    .prepare('SELECT id, timestamp, username, tcode, action, entity_type, document_number FROM audit_logs ORDER BY id DESC LIMIT 12')
    .all();

  res.json({
    kpis: {
      totalPos,
      pendingPrs,
      openPos,
      pendingPoReleases,
      totalInventoryValue: Number(totalInventoryValue.toFixed(2)),
      goodsReceipts,
      pendingInvoices,
      blockedInvoices,
      vendorOutstanding: Number(vendorOutstanding.toFixed(2)),
      completedPayments,
      totalPaidAmount: Number(totalPaidAmount.toFixed(2)),
    },
    approvals: {
      prsAwaiting,
      posAwaiting,
      blockedInvList,
    },
    recentAudit,
  });
});

// 8 Standard ERP Reports
router.get('/po-history', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT po.po_number, po.doc_date, po.vendor_code, v.name as vendor_name, po.release_status, po.status as po_status,
              poi.item_no, poi.material_code, m.description as material_description,
              poi.quantity as ordered_qty, poi.received_qty, poi.invoiced_qty, poi.net_price,
              ROUND(poi.quantity * poi.net_price, 2) as ordered_value,
              ROUND(poi.received_qty * poi.net_price, 2) as received_value,
              ROUND(poi.invoiced_qty * poi.net_price, 2) as invoiced_value
       FROM po_items poi
       JOIN purchase_orders po ON po.id = poi.po_id
       JOIN vendors v ON v.code = po.vendor_code
       JOIN materials m ON m.code = poi.material_code
       ORDER BY po.id DESC, poi.item_no ASC`
    )
    .all();
  res.json(rows);
});

// MB5S: GR/IR Reconciliation Report
router.get('/grir-reconciliation', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT po.po_number, po.doc_date, po.vendor_code, v.name as vendor_name,
              poi.item_no, poi.material_code, m.description as material_description,
              poi.net_price, poi.received_qty, poi.invoiced_qty,
              ROUND(poi.received_qty * poi.net_price, 2) as gr_value,
              ROUND(poi.invoiced_qty * poi.net_price, 2) as ir_value,
              ROUND((poi.received_qty - poi.invoiced_qty) * poi.net_price, 2) as gr_ir_variance_value,
              (poi.received_qty - poi.invoiced_qty) as gr_ir_variance_qty
       FROM po_items poi
       JOIN purchase_orders po ON po.id = poi.po_id
       JOIN vendors v ON v.code = po.vendor_code
       JOIN materials m ON m.code = poi.material_code
       WHERE poi.received_qty > 0 OR poi.invoiced_qty > 0
       ORDER BY ABS(poi.received_qty - poi.invoiced_qty) DESC, po.id DESC`
    )
    .all();
  res.json(rows);
});

router.get('/invoice-register', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT si.invoice_doc_number, si.vendor_invoice_ref, si.doc_type, si.invoice_date, si.posting_date, si.due_date,
              si.vendor_code, v.name as vendor_name, po.po_number,
              si.net_amount, si.tax_amount, si.gross_amount, si.paid_amount,
              ROUND(si.gross_amount - si.paid_amount, 2) as balance_due,
              si.three_way_match_status, si.status, si.block_reason
       FROM supplier_invoices si
       JOIN vendors v ON v.code = si.vendor_code
       LEFT JOIN purchase_orders po ON po.id = si.po_id
       ORDER BY si.id DESC`
    )
    .all();
  res.json(rows);
});

router.get('/purchase-analysis', (_req, res) => {
  const byVendor = db
    .prepare(
      `SELECT v.code as vendor_code, v.name as vendor_name,
              COUNT(DISTINCT po.id) as po_count,
              COALESCE(SUM(po.total_net_value), 0) as total_net_spend,
              COALESCE(SUM(po.total_gross_value), 0) as total_gross_spend
       FROM vendors v
       LEFT JOIN purchase_orders po ON po.vendor_code = v.code AND po.status != 'CANCELLED'
       GROUP BY v.code
       ORDER BY total_net_spend DESC`
    )
    .all();

  const byMaterialGroup = db
    .prepare(
      `SELECT m.material_group,
              COUNT(DISTINCT poi.po_id) as po_count,
              COALESCE(SUM(poi.quantity), 0) as total_qty,
              COALESCE(SUM(poi.quantity * poi.net_price), 0) as total_spend
       FROM po_items poi
       JOIN materials m ON m.code = poi.material_code
       JOIN purchase_orders po ON po.id = poi.po_id AND po.status != 'CANCELLED'
       GROUP BY m.material_group
       ORDER BY total_spend DESC`
    )
    .all();

  res.json({ byVendor, byMaterialGroup });
});

router.get('/payment-register', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT vp.payment_doc_number, vp.payment_date, vp.payment_method, vp.vendor_code, v.name as vendor_name,
              vp.bank_account_code, vp.total_amount, vp.status, ad.acc_doc_number
       FROM vendor_payments vp
       JOIN vendors v ON v.code = vp.vendor_code
       LEFT JOIN accounting_documents ad ON ad.id = vp.acc_doc_id
       ORDER BY vp.id DESC`
    )
    .all();
  res.json(rows);
});

// SNRO: Number Ranges
router.get('/number-ranges', (_req, res) => {
  res.json(db.prepare('SELECT * FROM number_ranges ORDER BY object_code ASC').all());
});

router.patch('/number-ranges/:objectCode', requireRole('ADMIN'), (req: AuthRequest, res) => {
  const objectCode = req.params.objectCode.toUpperCase();
  const { prefix, currentNumber, minNumber, maxNumber } = req.body as {
    prefix?: string;
    currentNumber?: number;
    minNumber?: number;
    maxNumber?: number;
  };
  const existing = db.prepare('SELECT * FROM number_ranges WHERE object_code = ?').get(objectCode) as
    | Record<string, string | number | null>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: `Number range ${objectCode} not found.` });
    return;
  }

  db.prepare(
    'UPDATE number_ranges SET prefix = ?, current_number = ?, min_number = ?, max_number = ? WHERE object_code = ?'
  ).run(
    prefix ?? existing.prefix,
    typeof currentNumber === 'number' ? currentNumber : existing.current_number,
    typeof minNumber === 'number' ? minNumber : existing.min_number,
    typeof maxNumber === 'number' ? maxNumber : existing.max_number,
    objectCode
  );

  recordAuditLog({
    user: req.user,
    tcode: 'SNRO',
    action: 'UPDATE_NUMBER_RANGE',
    entityType: 'NUMBER_RANGE',
    entityId: objectCode,
  });
  res.json({ ok: true });
});

// AUT10: Audit Logs
router.get('/audit-logs', (req, res) => {
  const tcode = String(req.query.tcode || '').trim().toUpperCase();
  let sql = 'SELECT * FROM audit_logs WHERE 1=1';
  const params: string[] = [];
  if (tcode) {
    sql += ' AND tcode = ?';
    params.push(tcode);
  }
  sql += ' ORDER BY id DESC LIMIT 200';
  res.json(db.prepare(sql).all(...params));
});

export default router;
