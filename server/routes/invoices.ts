import { Router } from 'express';
import { db } from '../db.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRole,
  getNextNumber,
  recordAuditLog,
  recordDocFlow,
  postAccountingDocument,
  getMappedGlAccount,
  runInTransaction,
} from '../auth.ts';

const router = Router();
router.use(requireAuth);

function findRootDoc(docType: string, docNumber: string): { rootDocType: string; rootDocNumber: string } {
  const row = db
    .prepare(
      'SELECT root_doc_type, root_doc_number FROM document_flow WHERE succeeding_doc_type = ? AND succeeding_doc_number = ? LIMIT 1'
    )
    .get(docType, docNumber) as { root_doc_type: string; root_doc_number: string } | undefined;
  return row ? { rootDocType: row.root_doc_type, rootDocNumber: row.root_doc_number } : { rootDocType: docType, rootDocNumber: docNumber };
}

function postInvoiceAccounting(params: {
  invoiceId: number;
  invoiceDocNumber: string;
  docType: 'INVOICE' | 'CREDIT_MEMO' | 'DEBIT_MEMO';
  vendorCode: string;
  companyCode: string;
  postingDate: string;
  poId: number | null;
  userId?: number;
}): { accDocId: number; accDocNumber: string } {
  const inv = db.prepare('SELECT * FROM supplier_invoices WHERE id = ?').get(params.invoiceId) as {
    net_amount: number;
    tax_amount: number;
    gross_amount: number;
  };
  const items = db
    .prepare(
      `SELECT sii.*, m.valuation_class
       FROM supplier_invoice_items sii
       JOIN materials m ON m.code = sii.material_code
       WHERE sii.invoice_id = ?`
    )
    .all(params.invoiceId) as Array<{
    po_item_id: number | null;
    quantity: number;
    unit_price: number;
    net_amount: number;
    tax_amount: number;
    po_price: number;
    variance_amount: number;
    valuation_class: string;
  }>;

  const isCredit = params.docType === 'CREDIT_MEMO';
  const lines: Array<{
    glAccountCode: string;
    vendorCode?: string | null;
    debitCredit: 'D' | 'C';
    amount: number;
    itemText: string;
    clearingStatus?: 'OPEN' | 'CLEARED';
  }> = [];

  for (const it of items) {
    const wrxAcc = getMappedGlAccount(it.valuation_class, 'WRX');
    const prdAcc = getMappedGlAccount(it.valuation_class, 'PRD');
    const poVal = Number((it.quantity * (it.po_price || it.unit_price)).toFixed(2));
    const variance = Number((it.net_amount - poVal).toFixed(2));

    lines.push({
      glAccountCode: wrxAcc,
      debitCredit: isCredit ? 'C' : 'D',
      amount: poVal,
      itemText: `WRX GR/IR Clearing (${params.invoiceDocNumber})`,
      clearingStatus: 'CLEARED',
    });

    if (Math.abs(variance) > 0.01) {
      const drCr = isCredit ? (variance > 0 ? 'C' : 'D') : variance > 0 ? 'D' : 'C';
      lines.push({
        glAccountCode: prdAcc,
        debitCredit: drCr,
        amount: Math.abs(variance),
        itemText: `PRD Invoice Price Variance`,
      });
    }

    if (it.po_item_id) {
      const delta = isCredit ? -it.quantity : it.quantity;
      db.prepare('UPDATE po_items SET invoiced_qty = MAX(0, invoiced_qty + ?) WHERE id = ?').run(delta, it.po_item_id);
    }
  }

  if (inv.tax_amount > 0) {
    lines.push({
      glAccountCode: getMappedGlAccount('3000', 'VST'),
      debitCredit: isCredit ? 'C' : 'D',
      amount: inv.tax_amount,
      itemText: `VST Input Tax / GST (${params.invoiceDocNumber})`,
    });
  }

  lines.push({
    glAccountCode: getMappedGlAccount('3000', 'KBS'),
    vendorCode: params.vendorCode,
    debitCredit: isCredit ? 'D' : 'C',
    amount: inv.gross_amount,
    itemText: `KBS Vendor Payable ${params.vendorCode}`,
    clearingStatus: 'OPEN',
  });

  const acc = postAccountingDocument({
    companyCode: params.companyCode,
    postingDate: params.postingDate,
    docType: 'RE',
    referenceDocType: 'INVOICE',
    referenceDocNumber: params.invoiceDocNumber,
    headerText: `${params.docType} ${params.invoiceDocNumber}`,
    lines,
    userId: params.userId,
  });

  if (params.poId) {
    const po = db.prepare('SELECT po_number FROM purchase_orders WHERE id = ?').get(params.poId) as
      | { po_number: string }
      | undefined;
    const poItems = db.prepare('SELECT quantity, invoiced_qty FROM po_items WHERE po_id = ?').all(params.poId) as Array<{
      quantity: number;
      invoiced_qty: number;
    }>;
    const allInvoiced = poItems.every((r) => r.invoiced_qty >= r.quantity - 0.0001);
    if (allInvoiced && !isCredit) {
      db.prepare(`UPDATE purchase_orders SET status = 'INVOICED' WHERE id = ? AND status != 'PAID'`).run(params.poId);
    }
    if (po) {
      const root = findRootDoc('PO', po.po_number);
      recordDocFlow({
        rootDocType: root.rootDocType,
        rootDocNumber: root.rootDocNumber,
        precedingDocType: 'INVOICE',
        precedingDocNumber: params.invoiceDocNumber,
        succeedingDocType: 'ACCDOC',
        succeedingDocNumber: acc.accDocNumber,
      });
    }
  }

  return { accDocId: acc.id, accDocNumber: acc.accDocNumber };
}

// List Supplier Invoices
router.get('/', (req, res) => {
  const status = String(req.query.status || '').trim();
  const vendorCode = String(req.query.vendorCode || '').trim();
  let sql = `
    SELECT si.*, v.name as vendor_name, po.po_number
    FROM supplier_invoices si
    JOIN vendors v ON v.code = si.vendor_code
    LEFT JOIN purchase_orders po ON po.id = si.po_id
    WHERE 1=1
  `;
  const params: string[] = [];
  if (status) {
    sql += ' AND si.status = ?';
    params.push(status);
  }
  if (vendorCode) {
    sql += ' AND si.vendor_code = ?';
    params.push(vendorCode);
  }
  sql += ' ORDER BY si.id DESC';

  const invoices = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const itemStmt = db.prepare(`
    SELECT sii.*, m.description as material_description
    FROM supplier_invoice_items sii
    JOIN materials m ON m.code = sii.material_code
    WHERE sii.invoice_id = ?
    ORDER BY sii.item_no ASC
  `);
  for (const inv of invoices) {
    inv.items = itemStmt.all(Number(inv.id));
  }
  res.json(invoices);
});

// MIRO: Create Supplier Invoice / Credit Memo / Debit Memo with Three-Way Match & Duplicate Detection
router.post('/', requireRole('ADMIN', 'AP_CLERK', 'FINANCE'), (req: AuthRequest, res) => {
  const {
    vendorInvoiceRef,
    docType,
    vendorCode,
    poId,
    invoiceDate,
    postingDate,
    dueDate,
    manualBlock,
    blockReason,
    items,
  } = req.body as {
    vendorInvoiceRef?: string;
    docType?: 'INVOICE' | 'CREDIT_MEMO' | 'DEBIT_MEMO';
    vendorCode?: string;
    poId?: number | null;
    invoiceDate?: string;
    postingDate?: string;
    dueDate?: string;
    manualBlock?: boolean;
    blockReason?: string;
    items?: Array<{
      poItemId?: number | null;
      materialCode: string;
      quantity: number;
      unitPrice: number;
      taxRate?: number;
    }>;
  };

  if (!vendorInvoiceRef || !vendorCode || !items || items.length === 0) {
    res.status(400).json({ error: 'Vendor invoice reference, vendor, and line items are required.' });
    return;
  }

  const cleanRef = vendorInvoiceRef.trim();
  const invDocType = docType || 'INVOICE';
  const invDate = invoiceDate || new Date().toISOString().slice(0, 10);
  const postDate = postingDate || invDate;
  const calcDue = dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const out = runInTransaction(() => {
    // 1. Duplicate Invoice Detection
    const dup = db
      .prepare(
        `SELECT invoice_doc_number FROM supplier_invoices
         WHERE vendor_code = ? AND UPPER(vendor_invoice_ref) = UPPER(?) AND doc_type = ? AND status != 'REVERSED'`
      )
      .get(vendorCode, cleanRef, invDocType) as { invoice_doc_number: string } | undefined;
    if (dup) {
      throw new Error(
        `Duplicate Invoice Detected: Reference "${cleanRef}" already exists for Vendor ${vendorCode} (${dup.invoice_doc_number}).`
      );
    }

    const vendor = db
      .prepare('SELECT code, company_code, gst_rate, is_blocked FROM vendors WHERE code = ?')
      .get(vendorCode) as { code: string; company_code: string; gst_rate: number; is_blocked: number } | undefined;
    if (!vendor) throw new Error(`Vendor ${vendorCode} not found.`);

    let poRow: { id: number; po_number: string; company_code: string } | undefined;
    if (poId) {
      poRow = db.prepare('SELECT id, po_number, company_code FROM purchase_orders WHERE id = ?').get(poId) as
        | { id: number; po_number: string; company_code: string }
        | undefined;
      if (!poRow) throw new Error('Referenced Purchase Order not found.');
    }

    // 2. Three-Way Matching (PO vs GR vs Invoice)
    let matchStatus: 'MATCHED' | 'PRICE_VARIANCE' | 'QTY_VARIANCE' | 'NO_GR' | 'MANUAL' = 'MATCHED';
    let autoBlockReason = '';
    let shouldBlock = Boolean(manualBlock);
    if (manualBlock) {
      autoBlockReason = blockReason || 'Manual payment block set during MIRO verification';
    }

    let netTotal = 0;
    let taxTotal = 0;
    const enrichedItems: Array<{
      itemNo: number;
      poItemId: number | null;
      materialCode: string;
      quantity: number;
      unitPrice: number;
      netAmount: number;
      taxRate: number;
      taxAmount: number;
      poQty: number;
      grQty: number;
      poPrice: number;
      varianceAmount: number;
    }> = [];

    items.forEach((it, idx) => {
      if (!it.quantity || it.quantity <= 0 || !it.unitPrice || it.unitPrice <= 0) {
        throw new Error('Invoice item quantity and unit price must be positive.');
      }
      const taxRate = typeof it.taxRate === 'number' ? it.taxRate : vendor.gst_rate;
      const lineNet = Number((it.quantity * it.unitPrice).toFixed(2));
      const lineTax = Number((lineNet * (taxRate / 100)).toFixed(2));
      netTotal += lineNet;
      taxTotal += lineTax;

      let poQty = it.quantity;
      let grQty = it.quantity;
      let poPrice = it.unitPrice;
      let variance = 0;

      if (it.poItemId && invDocType === 'INVOICE') {
        const poItem = db.prepare('SELECT * FROM po_items WHERE id = ?').get(it.poItemId) as
          | {
              id: number;
              quantity: number;
              received_qty: number;
              invoiced_qty: number;
              net_price: number;
              gr_based_iv: number;
            }
          | undefined;
        if (!poItem) throw new Error(`PO item ${it.poItemId} not found.`);

        poQty = poItem.quantity;
        grQty = poItem.received_qty;
        poPrice = poItem.net_price;
        const availableToInvoice = Number((poItem.received_qty - poItem.invoiced_qty).toFixed(4));
        variance = Number(((it.unitPrice - poItem.net_price) * it.quantity).toFixed(2));

        if (poItem.gr_based_iv === 1 && poItem.received_qty <= 0) {
          matchStatus = 'NO_GR';
          shouldBlock = true;
          autoBlockReason = `3-Way Match Failed: No Goods Receipt posted yet for PO Item (${it.materialCode}).`;
        } else if (poItem.gr_based_iv === 1 && it.quantity > availableToInvoice + 0.0001) {
          matchStatus = 'QTY_VARIANCE';
          shouldBlock = true;
          autoBlockReason = `3-Way Match Qty Block: Invoiced ${it.quantity} exceeds open GR qty ${availableToInvoice} for ${it.materialCode}.`;
        } else if (Math.abs(it.unitPrice - poItem.net_price) > 0.01) {
          matchStatus = 'PRICE_VARIANCE';
          const pctDiff = Math.abs(it.unitPrice - poItem.net_price) / poItem.net_price;
          if (pctDiff > 0.02) {
            shouldBlock = true;
            autoBlockReason = `3-Way Match Price Variance (${(pctDiff * 100).toFixed(1)}%): PO $${poItem.net_price} vs Inv $${it.unitPrice}.`;
          }
        }
      }

      enrichedItems.push({
        itemNo: (idx + 1) * 10,
        poItemId: it.poItemId ?? null,
        materialCode: it.materialCode,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        netAmount: lineNet,
        taxRate,
        taxAmount: lineTax,
        poQty,
        grQty,
        poPrice,
        varianceAmount: variance,
      });
    });

    const grossTotal = Number((netTotal + taxTotal).toFixed(2));
    const invoiceDocNumber = getNextNumber('INV');
    const initialStatus = shouldBlock ? 'BLOCKED' : 'POSTED';

    const invInfo = db
      .prepare(
        `INSERT INTO supplier_invoices (invoice_doc_number, vendor_invoice_ref, doc_type, vendor_code, company_code, po_id, invoice_date, posting_date, due_date, net_amount, tax_amount, gross_amount, three_way_match_status, status, block_reason, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invoiceDocNumber,
        cleanRef,
        invDocType,
        vendor.code,
        vendor.company_code,
        poRow?.id ?? null,
        invDate,
        postDate,
        calcDue,
        Number(netTotal.toFixed(2)),
        Number(taxTotal.toFixed(2)),
        grossTotal,
        matchStatus,
        initialStatus,
        autoBlockReason,
        req.user?.id ?? null
      );
    const invoiceId = Number(invInfo.lastInsertRowid);

    const itemStmt = db.prepare(
      `INSERT INTO supplier_invoice_items (invoice_id, item_no, po_item_id, material_code, quantity, unit_price, net_amount, tax_rate, tax_amount, po_qty, gr_qty, po_price, variance_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const ei of enrichedItems) {
      itemStmt.run(
        invoiceId,
        ei.itemNo,
        ei.poItemId,
        ei.materialCode,
        ei.quantity,
        ei.unitPrice,
        ei.netAmount,
        ei.taxRate,
        ei.taxAmount,
        ei.poQty,
        ei.grQty,
        ei.poPrice,
        ei.varianceAmount
      );
    }

    if (poRow) {
      const root = findRootDoc('PO', poRow.po_number);
      recordDocFlow({
        rootDocType: root.rootDocType,
        rootDocNumber: root.rootDocNumber,
        precedingDocType: 'PO',
        precedingDocNumber: poRow.po_number,
        succeedingDocType: 'INVOICE',
        succeedingDocNumber: invoiceDocNumber,
      });
    }

    let accDocNumber: string | null = null;
    if (initialStatus === 'POSTED') {
      const acc = postInvoiceAccounting({
        invoiceId,
        invoiceDocNumber,
        docType: invDocType,
        vendorCode: vendor.code,
        companyCode: vendor.company_code,
        postingDate: postDate,
        poId: poRow?.id ?? null,
        userId: req.user?.id,
      });
      accDocNumber = acc.accDocNumber;
    }

    recordAuditLog({
      user: req.user,
      tcode: 'MIRO',
      action: `CREATE_${invDocType}_${initialStatus}`,
      entityType: 'SUPPLIER_INVOICE',
      entityId: invoiceId,
      documentNumber: invoiceDocNumber,
      details: { vendorInvoiceRef: cleanRef, matchStatus, grossTotal, accDocNumber },
    });

    return {
      invoiceId,
      invoiceDocNumber,
      status: initialStatus,
      threeWayMatchStatus: matchStatus,
      blockReason: autoBlockReason,
      accDocNumber,
    };
  });

  res.status(201).json(out);
});

// MRBR: Release Blocked Invoice (and post accounting document)
router.post('/:id/release', requireRole('ADMIN', 'FINANCE', 'APPROVER'), (req: AuthRequest, res) => {
  const invoiceId = Number(req.params.id);

  const out = runInTransaction(() => {
    const inv = db.prepare('SELECT * FROM supplier_invoices WHERE id = ?').get(invoiceId) as
      | {
          id: number;
          invoice_doc_number: string;
          doc_type: 'INVOICE' | 'CREDIT_MEMO' | 'DEBIT_MEMO';
          vendor_code: string;
          company_code: string;
          po_id: number | null;
          posting_date: string;
          status: string;
        }
      | undefined;
    if (!inv) throw new Error('Supplier invoice not found.');
    if (inv.status !== 'BLOCKED') {
      throw new Error(`Invoice ${inv.invoice_doc_number} is in status ${inv.status}, not BLOCKED.`);
    }

    // Check if an RE accounting doc was already posted for this invoice
    const existingAcc = db
      .prepare(`SELECT acc_doc_number FROM accounting_documents WHERE reference_doc_type = 'INVOICE' AND reference_doc_number = ?`)
      .get(inv.invoice_doc_number) as { acc_doc_number: string } | undefined;

    db.prepare(`UPDATE supplier_invoices SET status = 'POSTED', block_reason = '' WHERE id = ?`).run(invoiceId);

    let accDocNumber = existingAcc?.acc_doc_number ?? null;
    if (!existingAcc) {
      const acc = postInvoiceAccounting({
        invoiceId: inv.id,
        invoiceDocNumber: inv.invoice_doc_number,
        docType: inv.doc_type,
        vendorCode: inv.vendor_code,
        companyCode: inv.company_code,
        postingDate: inv.posting_date,
        poId: inv.po_id,
        userId: req.user?.id,
      });
      accDocNumber = acc.accDocNumber;
    }

    recordAuditLog({
      user: req.user,
      tcode: 'MRBR',
      action: 'RELEASE_BLOCKED_INVOICE',
      entityType: 'SUPPLIER_INVOICE',
      entityId: invoiceId,
      documentNumber: inv.invoice_doc_number,
      details: { accDocNumber },
    });

    return { ok: true, status: 'POSTED', accDocNumber };
  });

  res.json(out);
});

// Manual Block Invoice
router.post('/:id/block', requireRole('ADMIN', 'AP_CLERK', 'FINANCE'), (req: AuthRequest, res) => {
  const invoiceId = Number(req.params.id);
  const { reason } = req.body as { reason?: string };
  const inv = db.prepare('SELECT id, invoice_doc_number, status FROM supplier_invoices WHERE id = ?').get(invoiceId) as
    | { id: number; invoice_doc_number: string; status: string }
    | undefined;
  if (!inv) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }
  if (inv.status === 'PAID' || inv.status === 'REVERSED') {
    res.status(400).json({ error: `Cannot block invoice in status ${inv.status}.` });
    return;
  }
  db.prepare(`UPDATE supplier_invoices SET status = 'BLOCKED', block_reason = ? WHERE id = ?`).run(
    reason || 'Manual payment block',
    invoiceId
  );
  recordAuditLog({
    user: req.user,
    tcode: 'MRBR',
    action: 'BLOCK_INVOICE',
    entityType: 'SUPPLIER_INVOICE',
    entityId: invoiceId,
    documentNumber: inv.invoice_doc_number,
  });
  res.json({ ok: true });
});

// MR8M: Reverse Supplier Invoice
router.post('/:id/reverse', requireRole('ADMIN', 'AP_CLERK', 'FINANCE'), (req: AuthRequest, res) => {
  const invoiceId = Number(req.params.id);

  const out = runInTransaction(() => {
    const inv = db.prepare('SELECT * FROM supplier_invoices WHERE id = ?').get(invoiceId) as
      | {
          id: number;
          invoice_doc_number: string;
          vendor_code: string;
          company_code: string;
          po_id: number | null;
          paid_amount: number;
          status: string;
        }
      | undefined;
    if (!inv) throw new Error('Invoice not found.');
    if (inv.status === 'REVERSED') throw new Error('Invoice is already reversed.');
    if (inv.paid_amount > 0) {
      throw new Error('Cannot reverse invoice with existing vendor payments. Reverse payment first.');
    }

    const origAcc = db
      .prepare(
        `SELECT * FROM accounting_documents WHERE reference_doc_type = 'INVOICE' AND reference_doc_number = ? LIMIT 1`
      )
      .get(inv.invoice_doc_number) as { id: number; acc_doc_number: string } | undefined;

    let revAccNumber: string | null = null;
    if (origAcc) {
      const origLines = db
        .prepare('SELECT * FROM accounting_document_items WHERE acc_doc_id = ?')
        .all(origAcc.id) as Array<{
        gl_account_code: string;
        vendor_code: string | null;
        debit_credit: 'D' | 'C';
        amount: number;
        item_text: string;
      }>;

      const revAcc = postAccountingDocument({
        companyCode: inv.company_code,
        postingDate: new Date().toISOString().slice(0, 10),
        docType: 'AB',
        referenceDocType: 'INVOICE_REV',
        referenceDocNumber: inv.invoice_doc_number,
        headerText: `MR8M Reversal of ${inv.invoice_doc_number}`,
        reversedDocId: origAcc.id,
        lines: origLines.map((l) => ({
          glAccountCode: l.gl_account_code,
          vendorCode: l.vendor_code,
          debitCredit: l.debit_credit === 'D' ? 'C' : 'D',
          amount: l.amount,
          itemText: `REV: ${l.item_text}`,
          clearingStatus: 'CLEARED',
        })),
        userId: req.user?.id,
      });
      revAccNumber = revAcc.accDocNumber;

      const items = db
        .prepare('SELECT po_item_id, quantity FROM supplier_invoice_items WHERE invoice_id = ?')
        .all(invoiceId) as Array<{ po_item_id: number | null; quantity: number }>;
      for (const it of items) {
        if (it.po_item_id) {
          db.prepare('UPDATE po_items SET invoiced_qty = MAX(0, invoiced_qty - ?) WHERE id = ?').run(
            it.quantity,
            it.po_item_id
          );
        }
      }
    }

    db.prepare(`UPDATE supplier_invoices SET status = 'REVERSED' WHERE id = ?`).run(invoiceId);

    recordAuditLog({
      user: req.user,
      tcode: 'MR8M',
      action: 'REVERSE_INVOICE',
      entityType: 'SUPPLIER_INVOICE',
      entityId: invoiceId,
      documentNumber: inv.invoice_doc_number,
      details: { revAccNumber },
    });

    return { ok: true, revAccNumber };
  });

  res.json(out);
});

export default router;
