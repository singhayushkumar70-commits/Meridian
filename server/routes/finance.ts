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

// FS10N: GL Accounts & Balances
router.get('/gl-accounts', (_req, res) => {
  const accounts = db.prepare('SELECT * FROM gl_accounts ORDER BY account_code ASC').all();
  const determination = db
    .prepare(
      `SELECT ad.*, gl.account_name
       FROM account_determination ad
       JOIN gl_accounts gl ON gl.account_code = ad.gl_account_code
       ORDER BY ad.valuation_class, ad.transaction_key`
    )
    .all();
  res.json({ accounts, determination });
});

// FB03: Accounting Documents & Line Items
router.get('/accounting-docs', (req, res) => {
  const docType = String(req.query.docType || '').trim();
  let sql = 'SELECT * FROM accounting_documents WHERE 1=1';
  const params: string[] = [];
  if (docType) {
    sql += ' AND doc_type = ?';
    params.push(docType);
  }
  sql += ' ORDER BY id DESC';

  const docs = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const itemStmt = db.prepare(`
    SELECT adi.*, gl.account_name, v.name as vendor_name
    FROM accounting_document_items adi
    JOIN gl_accounts gl ON gl.account_code = adi.gl_account_code
    LEFT JOIN vendors v ON v.code = adi.vendor_code
    WHERE adi.acc_doc_id = ?
    ORDER BY adi.line_no ASC
  `);
  for (const d of docs) {
    d.items = itemStmt.all(Number(d.id));
  }
  res.json(docs);
});

// FBL1N: Vendor Ledger & Open Payables
router.get('/vendor-ledger', (req, res) => {
  const vendorCode = String(req.query.vendorCode || '').trim();
  let sql = `
    SELECT adi.*,
           ad.acc_doc_number,
           ad.posting_date,
           ad.doc_type,
           ad.reference_doc_type,
           ad.reference_doc_number,
           ad.header_text,
           v.name as vendor_name
    FROM accounting_document_items adi
    JOIN accounting_documents ad ON ad.id = adi.acc_doc_id
    JOIN vendors v ON v.code = adi.vendor_code
    WHERE adi.vendor_code IS NOT NULL
  `;
  const params: string[] = [];
  if (vendorCode) {
    sql += ' AND adi.vendor_code = ?';
    params.push(vendorCode);
  }
  sql += ' ORDER BY ad.id DESC, adi.line_no ASC';

  const entries = db.prepare(sql).all(...params);
  const summary = db
    .prepare(
      `SELECT v.code as vendor_code, v.name as vendor_name, v.payment_terms,
              COALESCE(SUM(CASE WHEN si.status IN ('POSTED','BLOCKED','PARTIALLY_PAID','PAID') AND si.doc_type != 'CREDIT_MEMO' THEN si.gross_amount ELSE 0 END), 0) as total_invoiced,
              COALESCE(SUM(CASE WHEN si.status IN ('POSTED','BLOCKED','PARTIALLY_PAID','PAID') THEN si.paid_amount ELSE 0 END), 0) as total_paid,
              COALESCE(SUM(CASE WHEN si.status IN ('POSTED','BLOCKED','PARTIALLY_PAID') THEN (si.gross_amount - si.paid_amount) ELSE 0 END), 0) as outstanding_payable
       FROM vendors v
       LEFT JOIN supplier_invoices si ON si.vendor_code = v.code
       GROUP BY v.code
       ORDER BY outstanding_payable DESC`
    )
    .all();

  res.json({ entries, summary });
});

// List Vendor Payments
router.get('/payments', (_req, res) => {
  const payments = db
    .prepare(
      `SELECT vp.*, v.name as vendor_name, ad.acc_doc_number
       FROM vendor_payments vp
       JOIN vendors v ON v.code = vp.vendor_code
       LEFT JOIN accounting_documents ad ON ad.id = vp.acc_doc_id
       ORDER BY vp.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const allocStmt = db.prepare(`
    SELECT pa.*, si.invoice_doc_number, si.vendor_invoice_ref, si.gross_amount
    FROM payment_allocations pa
    JOIN supplier_invoices si ON si.id = pa.invoice_id
    WHERE pa.payment_id = ?
  `);
  for (const p of payments) {
    p.allocations = allocStmt.all(Number(p.id));
  }
  res.json(payments);
});

// F-53: Post Outgoing Vendor Payment
router.post('/payments', requireRole('ADMIN', 'FINANCE'), (req: AuthRequest, res) => {
  const { vendorCode, paymentDate, paymentMethod, bankAccountCode, allocations } = req.body as {
    vendorCode?: string;
    paymentDate?: string;
    paymentMethod?: 'WIRE' | 'ACH' | 'CHECK';
    bankAccountCode?: string;
    allocations?: Array<{ invoiceId: number; amount: number }>;
  };

  if (!vendorCode || !allocations || allocations.length === 0) {
    res.status(400).json({ error: 'Vendor and at least one open invoice allocation are required.' });
    return;
  }

  const payDate = paymentDate || new Date().toISOString().slice(0, 10);
  const bankAcc = bankAccountCode || '113100';

  const out = runInTransaction(() => {
    const vendor = db.prepare('SELECT code, name, company_code FROM vendors WHERE code = ?').get(vendorCode) as
      | { code: string; name: string; company_code: string }
      | undefined;
    if (!vendor) throw new Error(`Vendor ${vendorCode} not found.`);

    let totalPayment = 0;
    const verifiedAllocs: Array<{
      invoiceId: number;
      invoiceDocNumber: string;
      poId: number | null;
      amount: number;
      nextPaid: number;
      nextStatus: 'PARTIALLY_PAID' | 'PAID';
    }> = [];

    for (const al of allocations) {
      if (!al.amount || al.amount <= 0) throw new Error('Payment allocation amount must be positive.');
      const inv = db.prepare('SELECT * FROM supplier_invoices WHERE id = ? AND vendor_code = ?').get(
        al.invoiceId,
        vendorCode
      ) as
        | {
            id: number;
            invoice_doc_number: string;
            po_id: number | null;
            gross_amount: number;
            paid_amount: number;
            status: string;
          }
        | undefined;

      if (!inv) throw new Error(`Invoice ID ${al.invoiceId} not found for vendor ${vendorCode}.`);
      if (inv.status === 'BLOCKED') {
        throw new Error(`Invoice ${inv.invoice_doc_number} is BLOCKED. Release invoice (MRBR) before payment.`);
      }
      if (inv.status !== 'POSTED' && inv.status !== 'PARTIALLY_PAID') {
        throw new Error(`Invoice ${inv.invoice_doc_number} is in status ${inv.status} and cannot be paid.`);
      }

      const remaining = Number((inv.gross_amount - inv.paid_amount).toFixed(2));
      if (al.amount > remaining + 0.01) {
        throw new Error(
          `Overpayment blocked on ${inv.invoice_doc_number}: remaining balance is $${remaining.toFixed(2)}, attempted $${al.amount.toFixed(2)}.`
        );
      }

      const nextPaid = Number((inv.paid_amount + al.amount).toFixed(2));
      const nextStatus = nextPaid >= inv.gross_amount - 0.01 ? 'PAID' : 'PARTIALLY_PAID';
      totalPayment += al.amount;

      verifiedAllocs.push({
        invoiceId: inv.id,
        invoiceDocNumber: inv.invoice_doc_number,
        poId: inv.po_id,
        amount: Number(al.amount.toFixed(2)),
        nextPaid,
        nextStatus,
      });
    }

    totalPayment = Number(totalPayment.toFixed(2));
    const paymentDocNumber = getNextNumber('PAY');

    const acc = postAccountingDocument({
      companyCode: vendor.company_code,
      postingDate: payDate,
      docType: 'KZ',
      referenceDocType: 'PAYMENT',
      referenceDocNumber: paymentDocNumber,
      headerText: `F-53 Outgoing Payment to ${vendor.name}`,
      lines: [
        {
          glAccountCode: getMappedGlAccount('3000', 'KBS'),
          vendorCode: vendor.code,
          debitCredit: 'D',
          amount: totalPayment,
          itemText: `Clear AP Liability ${vendor.code} (${paymentDocNumber})`,
          clearingStatus: 'CLEARED',
        },
        {
          glAccountCode: bankAcc,
          debitCredit: 'C',
          amount: totalPayment,
          itemText: `${paymentMethod || 'ACH'} Outgoing Bank Clearing`,
          clearingStatus: 'OPEN',
        },
      ],
      userId: req.user?.id,
    });

    const payInfo = db
      .prepare(
        `INSERT INTO vendor_payments (payment_doc_number, company_code, vendor_code, payment_date, payment_method, bank_account_code, total_amount, status, acc_doc_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?)`
      )
      .run(
        paymentDocNumber,
        vendor.company_code,
        vendor.code,
        payDate,
        paymentMethod || 'ACH',
        bankAcc,
        totalPayment,
        acc.id,
        req.user?.id ?? null
      );
    const paymentId = Number(payInfo.lastInsertRowid);

    const allocStmt = db.prepare(
      'INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount) VALUES (?, ?, ?)'
    );
    const updInvStmt = db.prepare('UPDATE supplier_invoices SET paid_amount = ?, status = ? WHERE id = ?');

    for (const va of verifiedAllocs) {
      allocStmt.run(paymentId, va.invoiceId, va.amount);
      updInvStmt.run(va.nextPaid, va.nextStatus, va.invoiceId);

      // Find root doc for doc flow
      const rootRow = db
        .prepare(
          `SELECT root_doc_type, root_doc_number FROM document_flow WHERE succeeding_doc_type = 'INVOICE' AND succeeding_doc_number = ? LIMIT 1`
        )
        .get(va.invoiceDocNumber) as { root_doc_type: string; root_doc_number: string } | undefined;

      const rootType = rootRow?.root_doc_type ?? 'INVOICE';
      const rootNum = rootRow?.root_doc_number ?? va.invoiceDocNumber;

      recordDocFlow({
        rootDocType: rootType,
        rootDocNumber: rootNum,
        precedingDocType: 'INVOICE',
        precedingDocNumber: va.invoiceDocNumber,
        succeedingDocType: 'PAYMENT',
        succeedingDocNumber: paymentDocNumber,
      });
      recordDocFlow({
        rootDocType: rootType,
        rootDocNumber: rootNum,
        precedingDocType: 'PAYMENT',
        precedingDocNumber: paymentDocNumber,
        succeedingDocType: 'ACCDOC',
        succeedingDocNumber: acc.accDocNumber,
      });

      if (va.poId && va.nextStatus === 'PAID') {
        const unpaidCount = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM supplier_invoices WHERE po_id = ? AND status NOT IN ('PAID', 'REVERSED')`
          )
          .get(va.poId) as { cnt: number };
        if (unpaidCount.cnt === 0) {
          const poItems = db
            .prepare('SELECT quantity, invoiced_qty FROM po_items WHERE po_id = ?')
            .all(va.poId) as Array<{ quantity: number; invoiced_qty: number }>;
          const fullyInv = poItems.every((x) => x.invoiced_qty >= x.quantity - 0.0001);
          if (fullyInv) {
            db.prepare(`UPDATE purchase_orders SET status = 'PAID' WHERE id = ?`).run(va.poId);
          }
        }
      }
    }

    recordAuditLog({
      user: req.user,
      tcode: 'F-53',
      action: 'POST_VENDOR_PAYMENT',
      entityType: 'VENDOR_PAYMENT',
      entityId: paymentId,
      documentNumber: paymentDocNumber,
      details: { vendorCode: vendor.code, totalPayment, accDocNumber: acc.accDocNumber },
    });

    return { paymentId, paymentDocNumber, accDocNumber: acc.accDocNumber, totalPayment };
  });

  res.status(201).json(out);
});

// Document Flow Tracer (for any docNumber)
router.get('/doc-flow/:docNumber', (req, res) => {
  const docNumber = req.params.docNumber.trim().toUpperCase();
  const rootMatch = db
    .prepare(
      `SELECT root_doc_type, root_doc_number FROM document_flow
       WHERE root_doc_number = ? OR preceding_doc_number = ? OR succeeding_doc_number = ?
       LIMIT 1`
    )
    .get(docNumber, docNumber, docNumber) as { root_doc_type: string; root_doc_number: string } | undefined;

  if (!rootMatch) {
    res.json({ rootDocNumber: docNumber, links: [] });
    return;
  }

  const links = db
    .prepare('SELECT * FROM document_flow WHERE root_doc_number = ? ORDER BY id ASC')
    .all(rootMatch.root_doc_number);

  res.json({
    rootDocType: rootMatch.root_doc_type,
    rootDocNumber: rootMatch.root_doc_number,
    links,
  });
});

export default router;
