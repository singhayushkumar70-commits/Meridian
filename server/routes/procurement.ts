import { Router } from 'express';
import { db } from '../db.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRole,
  getNextNumber,
  recordAuditLog,
  recordDocFlow,
  runInTransaction,
} from '../auth.ts';

const router = Router();
router.use(requireAuth);

// --- PURCHASE REQUISITIONS (ME51N / ME54N) ---
router.get('/prs', (req, res) => {
  const status = String(req.query.status || '').trim();
  let sql = `
    SELECT pr.*, p.name as plant_name, pg.name as purchasing_group_name
    FROM purchase_requisitions pr
    JOIN plants p ON p.code = pr.plant_code
    JOIN purchasing_groups pg ON pg.code = pr.purchasing_group_code
    WHERE 1=1
  `;
  const params: string[] = [];
  if (status) {
    sql += ' AND pr.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY pr.id DESC';
  const prs = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(`
    SELECT pri.*, m.description as material_description, sl.code as sloc_code, sl.name as sloc_name
    FROM pr_items pri
    JOIN materials m ON m.code = pri.material_code
    JOIN storage_locations sl ON sl.id = pri.storage_location_id
    WHERE pri.pr_id = ?
    ORDER BY pri.item_no ASC
  `);

  for (const pr of prs) {
    pr.items = itemStmt.all(Number(pr.id));
  }
  res.json(prs);
});

router.post('/prs', requireRole('ADMIN', 'BUYER', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const { docDate, plantCode, purchasingGroupCode, notes, items } = req.body as {
    docDate?: string;
    plantCode?: string;
    purchasingGroupCode?: string;
    notes?: string;
    items?: Array<{
      materialCode: string;
      storageLocationId: number;
      quantity: number;
      estimatedPrice?: number;
      deliveryDate?: string;
    }>;
  };

  if (!plantCode || !purchasingGroupCode || !items || items.length === 0) {
    res.status(400).json({ error: 'Plant, purchasing group, and at least one line item are required.' });
    return;
  }

  const result = runInTransaction(() => {
    const prNumber = getNextNumber('PR');
    const info = db
      .prepare(
        `INSERT INTO purchase_requisitions (pr_number, doc_date, requester_id, requester_name, purchasing_group_code, plant_code, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?)`
      )
      .run(
        prNumber,
        docDate || new Date().toISOString().slice(0, 10),
        req.user?.id ?? null,
        req.user?.full_name || 'System User',
        purchasingGroupCode,
        plantCode,
        notes || ''
      );
    const prId = Number(info.lastInsertRowid);

    const matStmt = db.prepare('SELECT code, base_uom, moving_avg_price, is_blocked FROM materials WHERE code = ?');
    const itemStmt = db.prepare(
      `INSERT INTO pr_items (pr_id, item_no, material_code, plant_code, storage_location_id, quantity, uom, estimated_price, delivery_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    items.forEach((it, idx) => {
      const mat = matStmt.get(it.materialCode) as
        | { code: string; base_uom: string; moving_avg_price: number; is_blocked: number }
        | undefined;
      if (!mat) throw new Error(`Material ${it.materialCode} does not exist.`);
      if (mat.is_blocked === 1) throw new Error(`Material ${it.materialCode} is blocked for procurement.`);
      if (!it.quantity || it.quantity <= 0) throw new Error('PR item quantity must be positive.');

      itemStmt.run(
        prId,
        (idx + 1) * 10,
        mat.code,
        plantCode,
        it.storageLocationId,
        it.quantity,
        mat.base_uom,
        Number(it.estimatedPrice ?? mat.moving_avg_price),
        it.deliveryDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
      );
    });

    recordAuditLog({
      user: req.user,
      tcode: 'ME51N',
      action: 'CREATE_PR',
      entityType: 'PURCHASE_REQUISITION',
      entityId: prId,
      documentNumber: prNumber,
    });

    return { id: prId, prNumber };
  });

  res.status(201).json(result);
});

router.post('/prs/:id/approve', requireRole('ADMIN', 'APPROVER'), (req: AuthRequest, res) => {
  const prId = Number(req.params.id);
  const { decision } = req.body as { decision?: 'APPROVED' | 'REJECTED' };
  const target = db.prepare('SELECT * FROM purchase_requisitions WHERE id = ?').get(prId) as
    | { id: number; pr_number: string; status: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Purchase Requisition not found.' });
    return;
  }
  if (target.status !== 'PENDING_APPROVAL' && target.status !== 'DRAFT') {
    res.status(400).json({ error: `PR ${target.pr_number} is in status ${target.status} and cannot be approved/rejected.` });
    return;
  }

  const nextStatus = decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
  db.prepare(
    `UPDATE purchase_requisitions SET status = ?, approved_by = ?, approved_at = datetime('now') WHERE id = ?`
  ).run(nextStatus, req.user?.full_name || req.user?.username || 'Approver', prId);

  recordAuditLog({
    user: req.user,
    tcode: 'ME54N',
    action: nextStatus === 'APPROVED' ? 'APPROVE_PR' : 'REJECT_PR',
    entityType: 'PURCHASE_REQUISITION',
    entityId: prId,
    documentNumber: target.pr_number,
  });

  res.json({ ok: true, status: nextStatus });
});

// --- RFQs & QUOTATION COMPARISON (ME41 / ME47 / ME49) ---
router.get('/rfqs', (_req, res) => {
  const rfqs = db
    .prepare(
      `SELECT r.*, pr.pr_number, po.name as purchasing_org_name, pg.name as purchasing_group_name
       FROM rfqs r
       LEFT JOIN purchase_requisitions pr ON pr.id = r.pr_id
       JOIN purchasing_orgs po ON po.code = r.purchasing_org_code
       JOIN purchasing_groups pg ON pg.code = r.purchasing_group_code
       ORDER BY r.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const itemsStmt = db.prepare(`
    SELECT ri.*, m.description as material_description
    FROM rfq_items ri
    JOIN materials m ON m.code = ri.material_code
    WHERE ri.rfq_id = ?
    ORDER BY ri.item_no ASC
  `);
  const vendorsStmt = db.prepare(`
    SELECT rv.*, v.name as vendor_name, v.city as vendor_city
    FROM rfq_vendors rv
    JOIN vendors v ON v.code = rv.vendor_code
    WHERE rv.rfq_id = ?
    ORDER BY rv.total_quoted_value ASC
  `);
  const quotesStmt = db.prepare('SELECT * FROM rfq_quotations WHERE rfq_vendor_id = ?');

  for (const r of rfqs) {
    r.items = itemsStmt.all(Number(r.id));
    const vendors = vendorsStmt.all(Number(r.id)) as Array<Record<string, unknown>>;
    for (const v of vendors) {
      v.quotations = quotesStmt.all(Number(v.id));
    }
    r.vendors = vendors;
  }
  res.json(rfqs);
});

router.post('/rfqs', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const { prId, purchasingOrgCode, purchasingGroupCode, deadlineDate, vendorCodes, items } = req.body as {
    prId?: number | null;
    purchasingOrgCode?: string;
    purchasingGroupCode?: string;
    deadlineDate?: string;
    vendorCodes?: string[];
    items?: Array<{ materialCode: string; plantCode: string; quantity: number; targetPrice?: number }>;
  };

  if (!vendorCodes || vendorCodes.length === 0 || !items || items.length === 0) {
    res.status(400).json({ error: 'At least one vendor and one item are required to create an RFQ.' });
    return;
  }

  const result = runInTransaction(() => {
    const rfqNumber = getNextNumber('RFQ');
    const info = db
      .prepare(
        `INSERT INTO rfqs (rfq_number, pr_id, purchasing_org_code, purchasing_group_code, deadline_date, status)
         VALUES (?, ?, ?, ?, ?, 'OPEN')`
      )
      .run(
        rfqNumber,
        prId ?? null,
        purchasingOrgCode || '1000',
        purchasingGroupCode || '001',
        deadlineDate || new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10)
      );
    const rfqId = Number(info.lastInsertRowid);

    const matStmt = db.prepare('SELECT base_uom, moving_avg_price FROM materials WHERE code = ?');
    const itemStmt = db.prepare(
      `INSERT INTO rfq_items (rfq_id, item_no, material_code, plant_code, quantity, uom, target_price)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    items.forEach((it, idx) => {
      const mat = matStmt.get(it.materialCode) as { base_uom: string; moving_avg_price: number } | undefined;
      if (!mat) throw new Error(`Material ${it.materialCode} not found.`);
      itemStmt.run(
        rfqId,
        (idx + 1) * 10,
        it.materialCode,
        it.plantCode || '1000',
        it.quantity,
        mat.base_uom,
        Number(it.targetPrice ?? mat.moving_avg_price)
      );
    });

    const vStmt = db.prepare('INSERT INTO rfq_vendors (rfq_id, vendor_code, quotation_status) VALUES (?, ?, ?)');
    for (const vc of vendorCodes) {
      vStmt.run(rfqId, vc, 'PENDING');
    }

    if (prId) {
      const pr = db.prepare('SELECT pr_number FROM purchase_requisitions WHERE id = ?').get(prId) as
        | { pr_number: string }
        | undefined;
      if (pr) {
        recordDocFlow({
          rootDocType: 'PR',
          rootDocNumber: pr.pr_number,
          precedingDocType: 'PR',
          precedingDocNumber: pr.pr_number,
          succeedingDocType: 'RFQ',
          succeedingDocNumber: rfqNumber,
        });
      }
    }

    recordAuditLog({
      user: req.user,
      tcode: 'ME41',
      action: 'CREATE_RFQ',
      entityType: 'RFQ',
      entityId: rfqId,
      documentNumber: rfqNumber,
    });

    return { id: rfqId, rfqNumber };
  });

  res.status(201).json(result);
});

// ME47: Submit / Maintain Vendor Quotation for an RFQ
router.post('/rfqs/:id/quotations', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const rfqId = Number(req.params.id);
  const { rfqVendorId, validUntil, lines } = req.body as {
    rfqVendorId?: number;
    validUntil?: string;
    lines?: Array<{ rfqItemId: number; quotedPrice: number; leadTimeDays: number; remarks?: string }>;
  };

  if (!rfqVendorId || !lines || lines.length === 0) {
    res.status(400).json({ error: 'Vendor invitation ID and quoted line prices are required.' });
    return;
  }

  runInTransaction(() => {
    const rfqVendor = db
      .prepare('SELECT * FROM rfq_vendors WHERE id = ? AND rfq_id = ?')
      .get(rfqVendorId, rfqId) as { id: number; vendor_code: string } | undefined;
    if (!rfqVendor) throw new Error('RFQ vendor invitation not found.');

    let totalValue = 0;
    const upsertQuote = db.prepare(
      `INSERT INTO rfq_quotations (rfq_vendor_id, rfq_item_id, quoted_price, lead_time_days, remarks)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(rfq_vendor_id, rfq_item_id) DO UPDATE SET
         quoted_price = excluded.quoted_price,
         lead_time_days = excluded.lead_time_days,
         remarks = excluded.remarks`
    );
    const getItemQty = db.prepare('SELECT quantity FROM rfq_items WHERE id = ? AND rfq_id = ?');

    for (const ln of lines) {
      const item = getItemQty.get(ln.rfqItemId, rfqId) as { quantity: number } | undefined;
      if (!item) throw new Error(`RFQ item ${ln.rfqItemId} not found.`);
      if (ln.quotedPrice <= 0) throw new Error('Quoted price must be positive.');
      upsertQuote.run(rfqVendorId, ln.rfqItemId, ln.quotedPrice, ln.leadTimeDays || 7, ln.remarks || '');
      totalValue += item.quantity * ln.quotedPrice;
    }

    db.prepare(
      `UPDATE rfq_vendors
       SET quotation_status = 'SUBMITTED', quoted_date = date('now'), valid_until = ?, total_quoted_value = ?
       WHERE id = ?`
    ).run(validUntil || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), Number(totalValue.toFixed(2)), rfqVendorId);

    db.prepare(`UPDATE rfqs SET status = 'QUOTED' WHERE id = ? AND status = 'OPEN'`).run(rfqId);

    recordAuditLog({
      user: req.user,
      tcode: 'ME47',
      action: 'ENTER_QUOTATION',
      entityType: 'RFQ',
      entityId: rfqId,
      details: { vendorCode: rfqVendor.vendor_code, totalValue },
    });
  });

  res.json({ ok: true });
});

// ME49: Award Winning Vendor from Quotation Comparison & Create PO
router.post('/rfqs/:id/award', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const rfqId = Number(req.params.id);
  const { rfqVendorId } = req.body as { rfqVendorId?: number };
  if (!rfqVendorId) {
    res.status(400).json({ error: 'Select the winning vendor quotation to award.' });
    return;
  }

  const out = runInTransaction(() => {
    const rfq = db.prepare('SELECT * FROM rfqs WHERE id = ?').get(rfqId) as
      | { id: number; rfq_number: string; pr_id: number | null; purchasing_org_code: string; purchasing_group_code: string; status: string }
      | undefined;
    if (!rfq) throw new Error('RFQ not found.');
    if (rfq.status === 'AWARDED') throw new Error('RFQ has already been awarded.');

    const winner = db
      .prepare('SELECT * FROM rfq_vendors WHERE id = ? AND rfq_id = ?')
      .get(rfqVendorId, rfqId) as { id: number; vendor_code: string; quotation_status: string } | undefined;
    if (!winner || winner.quotation_status !== 'SUBMITTED') {
      throw new Error('Only a vendor with a submitted quotation can be awarded.');
    }

    const vendor = db
      .prepare('SELECT code, company_code, gst_rate, currency, is_blocked FROM vendors WHERE code = ?')
      .get(winner.vendor_code) as
      | { code: string; company_code: string; gst_rate: number; currency: string; is_blocked: number }
      | undefined;
    if (!vendor) throw new Error('Vendor not found.');
    if (vendor.is_blocked === 1) throw new Error(`Vendor ${vendor.code} is blocked.`);

    db.prepare(`UPDATE rfq_vendors SET quotation_status = 'AWARDED' WHERE id = ?`).run(rfqVendorId);
    db.prepare(`UPDATE rfq_vendors SET quotation_status = 'REJECTED' WHERE rfq_id = ? AND id != ?`).run(rfqId, rfqVendorId);
    db.prepare(`UPDATE rfqs SET status = 'AWARDED' WHERE id = ?`).run(rfqId);

    const rfqItems = db.prepare('SELECT * FROM rfq_items WHERE rfq_id = ? ORDER BY item_no ASC').all(rfqId) as Array<{
      id: number;
      item_no: number;
      material_code: string;
      plant_code: string;
      quantity: number;
      uom: string;
    }>;
    const quotes = db
      .prepare('SELECT * FROM rfq_quotations WHERE rfq_vendor_id = ?')
      .all(rfqVendorId) as Array<{ rfq_item_id: number; quoted_price: number; lead_time_days: number }>;

    const poNumber = getNextNumber('PO');
    let netTotal = 0;
    let taxTotal = 0;

    const poInfo = db
      .prepare(
        `INSERT INTO purchase_orders (po_number, vendor_code, company_code, purchasing_org_code, purchasing_group_code, doc_date, pr_id, rfq_id, currency, release_status, status, created_by)
         VALUES (?, ?, ?, ?, ?, date('now'), ?, ?, ?, 'PENDING_RELEASE', 'OPEN', ?)`
      )
      .run(
        poNumber,
        vendor.code,
        vendor.company_code,
        rfq.purchasing_org_code,
        rfq.purchasing_group_code,
        rfq.pr_id,
        rfqId,
        vendor.currency,
        req.user?.id ?? null
      );
    const poId = Number(poInfo.lastInsertRowid);

    const findSloc = db.prepare('SELECT id FROM storage_locations WHERE plant_code = ? ORDER BY code ASC LIMIT 1');
    const insertPoItem = db.prepare(
      `INSERT INTO po_items (po_id, item_no, material_code, plant_code, storage_location_id, quantity, uom, net_price, tax_rate, delivery_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const ri of rfqItems) {
      const q = quotes.find((x) => x.rfq_item_id === ri.id);
      const price = q ? q.quoted_price : 0;
      const lineNet = Number((ri.quantity * price).toFixed(2));
      const lineTax = Number((lineNet * (vendor.gst_rate / 100)).toFixed(2));
      netTotal += lineNet;
      taxTotal += lineTax;

      const sloc = findSloc.get(ri.plant_code) as { id: number } | undefined;
      const delDate = new Date(Date.now() + (q?.lead_time_days || 7) * 86400000).toISOString().slice(0, 10);
      insertPoItem.run(
        poId,
        ri.item_no,
        ri.material_code,
        ri.plant_code,
        sloc?.id ?? 1,
        ri.quantity,
        ri.uom,
        price,
        vendor.gst_rate,
        delDate
      );
    }

    db.prepare(
      'UPDATE purchase_orders SET total_net_value = ?, total_tax_value = ?, total_gross_value = ? WHERE id = ?'
    ).run(Number(netTotal.toFixed(2)), Number(taxTotal.toFixed(2)), Number((netTotal + taxTotal).toFixed(2)), poId);

    if (rfq.pr_id) {
      db.prepare(`UPDATE purchase_requisitions SET status = 'CONVERTED' WHERE id = ?`).run(rfq.pr_id);
      const pr = db.prepare('SELECT pr_number FROM purchase_requisitions WHERE id = ?').get(rfq.pr_id) as
        | { pr_number: string }
        | undefined;
      if (pr) {
        recordDocFlow({
          rootDocType: 'PR',
          rootDocNumber: pr.pr_number,
          precedingDocType: 'RFQ',
          precedingDocNumber: rfq.rfq_number,
          succeedingDocType: 'PO',
          succeedingDocNumber: poNumber,
        });
      }
    } else {
      recordDocFlow({
        rootDocType: 'RFQ',
        rootDocNumber: rfq.rfq_number,
        precedingDocType: 'RFQ',
        precedingDocNumber: rfq.rfq_number,
        succeedingDocType: 'PO',
        succeedingDocNumber: poNumber,
      });
    }

    recordAuditLog({
      user: req.user,
      tcode: 'ME49',
      action: 'AWARD_RFQ_TO_PO',
      entityType: 'PURCHASE_ORDER',
      entityId: poId,
      documentNumber: poNumber,
      details: { rfqNumber: rfq.rfq_number, vendorCode: vendor.code },
    });

    return { poId, poNumber };
  });

  res.status(201).json(out);
});

// --- PURCHASE INFO RECORDS (ME11) & SOURCE LIST (ME01) ---
router.get('/pirs', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT pir.*, v.name as vendor_name, m.description as material_description, p.name as plant_name
       FROM purchase_info_records pir
       JOIN vendors v ON v.code = pir.vendor_code
       JOIN materials m ON m.code = pir.material_code
       JOIN plants p ON p.code = pir.plant_code
       ORDER BY pir.id DESC`
    )
    .all();
  res.json(rows);
});

router.post('/pirs', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const { vendorCode, materialCode, purchasingOrgCode, plantCode, netPrice, plannedDeliveryDays, minOrderQty } =
    req.body as {
      vendorCode?: string;
      materialCode?: string;
      purchasingOrgCode?: string;
      plantCode?: string;
      netPrice?: number;
      plannedDeliveryDays?: number;
      minOrderQty?: number;
    };

  if (!vendorCode || !materialCode || !netPrice || netPrice <= 0) {
    res.status(400).json({ error: 'Vendor, material, and positive net price are required.' });
    return;
  }

  const pirNumber = getNextNumber('PIR');
  const info = db
    .prepare(
      `INSERT INTO purchase_info_records (pir_number, vendor_code, material_code, purchasing_org_code, plant_code, net_price, planned_delivery_days, min_order_qty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(vendor_code, material_code, purchasing_org_code, plant_code) DO UPDATE SET
         net_price = excluded.net_price,
         planned_delivery_days = excluded.planned_delivery_days,
         min_order_qty = excluded.min_order_qty`
    )
    .run(
      pirNumber,
      vendorCode,
      materialCode,
      purchasingOrgCode || '1000',
      plantCode || '1000',
      netPrice,
      plannedDeliveryDays || 7,
      minOrderQty || 1
    );

  recordAuditLog({
    user: req.user,
    tcode: 'ME11',
    action: 'MAINTAIN_PIR',
    entityType: 'PIR',
    entityId: Number(info.lastInsertRowid),
    documentNumber: pirNumber,
  });

  res.status(201).json({ ok: true, pirNumber });
});

router.get('/source-list', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT sl.*, v.name as vendor_name, m.description as material_description, p.name as plant_name
       FROM source_list sl
       JOIN vendors v ON v.code = sl.vendor_code
       JOIN materials m ON m.code = sl.material_code
       JOIN plants p ON p.code = sl.plant_code
       ORDER BY sl.id DESC`
    )
    .all();
  res.json(rows);
});

router.post('/source-list', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const { materialCode, plantCode, vendorCode, purchasingOrgCode, validFrom, validTo, isFixed, isBlocked } =
    req.body as {
      materialCode?: string;
      plantCode?: string;
      vendorCode?: string;
      purchasingOrgCode?: string;
      validFrom?: string;
      validTo?: string;
      isFixed?: boolean;
      isBlocked?: boolean;
    };

  if (!materialCode || !plantCode || !vendorCode) {
    res.status(400).json({ error: 'Material, plant, and vendor are required for source list entry.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO source_list (material_code, plant_code, vendor_code, purchasing_org_code, valid_from, valid_to, is_fixed, is_blocked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      materialCode,
      plantCode,
      vendorCode,
      purchasingOrgCode || '1000',
      validFrom || '2026-01-01',
      validTo || '2027-12-31',
      isFixed ? 1 : 0,
      isBlocked ? 1 : 0
    );

  recordAuditLog({
    user: req.user,
    tcode: 'ME01',
    action: 'CREATE_SOURCE_LIST',
    entityType: 'SOURCE_LIST',
    entityId: Number(info.lastInsertRowid),
  });
  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

// --- OUTLINE AGREEMENTS (ME31K Contracts / ME31L Scheduling Agreements) ---
router.get('/agreements', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT oa.*, v.name as vendor_name
       FROM outline_agreements oa
       JOIN vendors v ON v.code = oa.vendor_code
       ORDER BY oa.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(`
    SELECT oai.*, m.description as material_description
    FROM outline_agreement_items oai
    JOIN materials m ON m.code = oai.material_code
    WHERE oai.agreement_id = ?
    ORDER BY oai.item_no ASC
  `);
  for (const r of rows) {
    r.items = itemStmt.all(Number(r.id));
  }
  res.json(rows);
});

router.post('/agreements', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const { agreementType, vendorCode, purchasingOrgCode, purchasingGroupCode, validFrom, validTo, items } =
    req.body as {
      agreementType?: 'CONTRACT' | 'SCHEDULING_AGREEMENT';
      vendorCode?: string;
      purchasingOrgCode?: string;
      purchasingGroupCode?: string;
      validFrom?: string;
      validTo?: string;
      items?: Array<{
        materialCode: string;
        plantCode: string;
        targetQty: number;
        netPrice: number;
        scheduleDate?: string;
      }>;
    };

  if (!vendorCode || !items || items.length === 0) {
    res.status(400).json({ error: 'Vendor and at least one agreement line item are required.' });
    return;
  }

  const out = runInTransaction(() => {
    const agreementNumber = getNextNumber('OA');
    const targetValue = items.reduce((sum, i) => sum + i.targetQty * i.netPrice, 0);

    const info = db
      .prepare(
        `INSERT INTO outline_agreements (agreement_number, agreement_type, vendor_code, purchasing_org_code, purchasing_group_code, valid_from, valid_to, target_value, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`
      )
      .run(
        agreementNumber,
        agreementType || 'CONTRACT',
        vendorCode,
        purchasingOrgCode || '1000',
        purchasingGroupCode || '001',
        validFrom || '2026-01-01',
        validTo || '2026-12-31',
        Number(targetValue.toFixed(2))
      );
    const agreementId = Number(info.lastInsertRowid);

    const matStmt = db.prepare('SELECT base_uom FROM materials WHERE code = ?');
    const itemStmt = db.prepare(
      `INSERT INTO outline_agreement_items (agreement_id, item_no, material_code, plant_code, target_qty, net_price, uom, schedule_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    items.forEach((it, idx) => {
      const mat = matStmt.get(it.materialCode) as { base_uom: string } | undefined;
      if (!mat) throw new Error(`Material ${it.materialCode} not found.`);
      itemStmt.run(
        agreementId,
        (idx + 1) * 10,
        it.materialCode,
        it.plantCode || '1000',
        it.targetQty,
        it.netPrice,
        mat.base_uom,
        it.scheduleDate || null
      );
    });

    recordAuditLog({
      user: req.user,
      tcode: agreementType === 'SCHEDULING_AGREEMENT' ? 'ME31L' : 'ME31K',
      action: 'CREATE_OUTLINE_AGREEMENT',
      entityType: 'OUTLINE_AGREEMENT',
      entityId: agreementId,
      documentNumber: agreementNumber,
    });

    return { id: agreementId, agreementNumber };
  });

  res.status(201).json(out);
});

// --- PURCHASE ORDERS (ME21N / ME29N / ME59N) ---
router.get('/pos', (req, res) => {
  const status = String(req.query.status || '').trim();
  const releaseStatus = String(req.query.releaseStatus || '').trim();
  let sql = `
    SELECT po.*, v.name as vendor_name, v.gst_rate as vendor_gst_rate, v.payment_terms,
           pr.pr_number, rfq.rfq_number, oa.agreement_number
    FROM purchase_orders po
    JOIN vendors v ON v.code = po.vendor_code
    LEFT JOIN purchase_requisitions pr ON pr.id = po.pr_id
    LEFT JOIN rfqs rfq ON rfq.id = po.rfq_id
    LEFT JOIN outline_agreements oa ON oa.id = po.agreement_id
    WHERE 1=1
  `;
  const params: string[] = [];
  if (status) {
    sql += ' AND po.status = ?';
    params.push(status);
  }
  if (releaseStatus) {
    sql += ' AND po.release_status = ?';
    params.push(releaseStatus);
  }
  sql += ' ORDER BY po.id DESC';

  const pos = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const itemStmt = db.prepare(`
    SELECT poi.*, m.description as material_description, p.name as plant_name, sl.code as sloc_code, sl.name as sloc_name
    FROM po_items poi
    JOIN materials m ON m.code = poi.material_code
    JOIN plants p ON p.code = poi.plant_code
    JOIN storage_locations sl ON sl.id = poi.storage_location_id
    WHERE poi.po_id = ?
    ORDER BY poi.item_no ASC
  `);
  for (const po of pos) {
    po.items = itemStmt.all(Number(po.id));
  }
  res.json(pos);
});

router.post('/pos', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const { vendorCode, purchasingOrgCode, purchasingGroupCode, docDate, prId, agreementId, items } = req.body as {
    vendorCode?: string;
    purchasingOrgCode?: string;
    purchasingGroupCode?: string;
    docDate?: string;
    prId?: number | null;
    agreementId?: number | null;
    items?: Array<{
      materialCode: string;
      plantCode: string;
      storageLocationId: number;
      quantity: number;
      netPrice: number;
      deliveryDate?: string;
      prItemId?: number | null;
      grBasedIv?: boolean;
    }>;
  };

  if (!vendorCode || !items || items.length === 0) {
    res.status(400).json({ error: 'Vendor and at least one PO line item are required.' });
    return;
  }

  const out = runInTransaction(() => {
    const vendor = db
      .prepare('SELECT code, company_code, gst_rate, currency, is_blocked FROM vendors WHERE code = ?')
      .get(vendorCode) as
      | { code: string; company_code: string; gst_rate: number; currency: string; is_blocked: number }
      | undefined;

    if (!vendor) throw new Error(`Vendor ${vendorCode} does not exist.`);
    if (vendor.is_blocked === 1) throw new Error(`Vendor ${vendorCode} is blocked for purchasing (XK05).`);

    if (prId) {
      const pr = db.prepare('SELECT id, pr_number, status FROM purchase_requisitions WHERE id = ?').get(prId) as
        | { id: number; pr_number: string; status: string }
        | undefined;
      if (!pr) throw new Error('Referenced Purchase Requisition does not exist.');
      if (pr.status !== 'APPROVED' && pr.status !== 'CONVERTED') {
        throw new Error(`PR ${pr.pr_number} must be APPROVED before creating a Purchase Order.`);
      }
    }

    const poNumber = getNextNumber('PO');
    const info = db
      .prepare(
        `INSERT INTO purchase_orders (po_number, vendor_code, company_code, purchasing_org_code, purchasing_group_code, doc_date, pr_id, agreement_id, currency, release_status, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_RELEASE', 'OPEN', ?)`
      )
      .run(
        poNumber,
        vendor.code,
        vendor.company_code,
        purchasingOrgCode || '1000',
        purchasingGroupCode || '001',
        docDate || new Date().toISOString().slice(0, 10),
        prId ?? null,
        agreementId ?? null,
        vendor.currency,
        req.user?.id ?? null
      );
    const poId = Number(info.lastInsertRowid);

    const matStmt = db.prepare('SELECT code, base_uom, is_blocked FROM materials WHERE code = ?');
    const srcBlockStmt = db.prepare(
      'SELECT is_blocked FROM source_list WHERE material_code = ? AND plant_code = ? AND vendor_code = ? AND is_blocked = 1'
    );
    const itemStmt = db.prepare(
      `INSERT INTO po_items (po_id, item_no, material_code, plant_code, storage_location_id, pr_item_id, quantity, uom, net_price, tax_rate, delivery_date, gr_based_iv)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let netTotal = 0;
    let taxTotal = 0;

    items.forEach((it, idx) => {
      const mat = matStmt.get(it.materialCode) as { code: string; base_uom: string; is_blocked: number } | undefined;
      if (!mat) throw new Error(`Material ${it.materialCode} does not exist.`);
      if (mat.is_blocked === 1) throw new Error(`Material ${it.materialCode} is blocked (MM06).`);
      if (srcBlockStmt.get(it.materialCode, it.plantCode, vendor.code)) {
        throw new Error(`Vendor ${vendor.code} is blocked in Source List (ME01) for ${it.materialCode} at Plant ${it.plantCode}.`);
      }
      if (!it.quantity || it.quantity <= 0 || !it.netPrice || it.netPrice <= 0) {
        throw new Error('PO item quantity and net price must be positive.');
      }

      const lineNet = Number((it.quantity * it.netPrice).toFixed(2));
      const lineTax = Number((lineNet * (vendor.gst_rate / 100)).toFixed(2));
      netTotal += lineNet;
      taxTotal += lineTax;

      itemStmt.run(
        poId,
        (idx + 1) * 10,
        mat.code,
        it.plantCode,
        it.storageLocationId,
        it.prItemId ?? null,
        it.quantity,
        mat.base_uom,
        it.netPrice,
        vendor.gst_rate,
        it.deliveryDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        it.grBasedIv === false ? 0 : 1
      );

      if (it.prItemId) {
        db.prepare('UPDATE pr_items SET ordered_qty = ordered_qty + ?, status = ? WHERE id = ?').run(
          it.quantity,
          'ORDERED',
          it.prItemId
        );
      }
    });

    db.prepare(
      'UPDATE purchase_orders SET total_net_value = ?, total_tax_value = ?, total_gross_value = ? WHERE id = ?'
    ).run(Number(netTotal.toFixed(2)), Number(taxTotal.toFixed(2)), Number((netTotal + taxTotal).toFixed(2)), poId);

    if (prId) {
      db.prepare(`UPDATE purchase_requisitions SET status = 'CONVERTED' WHERE id = ?`).run(prId);
      const pr = db.prepare('SELECT pr_number FROM purchase_requisitions WHERE id = ?').get(prId) as
        | { pr_number: string }
        | undefined;
      if (pr) {
        recordDocFlow({
          rootDocType: 'PR',
          rootDocNumber: pr.pr_number,
          precedingDocType: 'PR',
          precedingDocNumber: pr.pr_number,
          succeedingDocType: 'PO',
          succeedingDocNumber: poNumber,
        });
      }
    }

    if (agreementId) {
      db.prepare('UPDATE outline_agreements SET released_value = released_value + ? WHERE id = ?').run(
        Number(netTotal.toFixed(2)),
        agreementId
      );
    }

    recordAuditLog({
      user: req.user,
      tcode: 'ME21N',
      action: 'CREATE_PO',
      entityType: 'PURCHASE_ORDER',
      entityId: poId,
      documentNumber: poNumber,
      details: { vendorCode: vendor.code, netTotal, taxTotal },
    });

    return { id: poId, poNumber };
  });

  res.status(201).json(out);
});

// ME59N: Automatic PO Creation from Approved PR
router.post('/prs/:id/convert-to-po', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const prId = Number(req.params.id);
  const { vendorCode } = req.body as { vendorCode?: string };

  const out = runInTransaction(() => {
    const pr = db.prepare('SELECT * FROM purchase_requisitions WHERE id = ?').get(prId) as
      | { id: number; pr_number: string; status: string; purchasing_group_code: string; plant_code: string }
      | undefined;
    if (!pr) throw new Error('Purchase Requisition not found.');
    if (pr.status !== 'APPROVED') {
      throw new Error(`PR ${pr.pr_number} must be APPROVED before automatic PO conversion (ME59N).`);
    }

    const prItems = db.prepare('SELECT * FROM pr_items WHERE pr_id = ?').all(prId) as Array<{
      id: number;
      item_no: number;
      material_code: string;
      plant_code: string;
      storage_location_id: number;
      quantity: number;
      uom: string;
      estimated_price: number;
      delivery_date: string;
    }>;

    // Resolve vendor from input or fixed source list
    let chosenVendor = vendorCode;
    if (!chosenVendor && prItems.length > 0) {
      const fixedSource = db
        .prepare(
          'SELECT vendor_code FROM source_list WHERE material_code = ? AND plant_code = ? AND is_fixed = 1 AND is_blocked = 0 LIMIT 1'
        )
        .get(prItems[0].material_code, prItems[0].plant_code) as { vendor_code: string } | undefined;
      chosenVendor = fixedSource?.vendor_code;
    }
    if (!chosenVendor) {
      throw new Error('No fixed vendor in Source List. Please select a vendor to convert PR to PO.');
    }

    const vendor = db
      .prepare('SELECT code, company_code, gst_rate, currency, is_blocked FROM vendors WHERE code = ?')
      .get(chosenVendor) as
      | { code: string; company_code: string; gst_rate: number; currency: string; is_blocked: number }
      | undefined;
    if (!vendor) throw new Error(`Vendor ${chosenVendor} not found.`);
    if (vendor.is_blocked === 1) throw new Error(`Vendor ${chosenVendor} is blocked.`);

    const poNumber = getNextNumber('PO');
    const poInfo = db
      .prepare(
        `INSERT INTO purchase_orders (po_number, vendor_code, company_code, purchasing_org_code, purchasing_group_code, doc_date, pr_id, currency, release_status, status, created_by)
         VALUES (?, ?, ?, '1000', ?, date('now'), ?, ?, 'PENDING_RELEASE', 'OPEN', ?)`
      )
      .run(
        poNumber,
        vendor.code,
        vendor.company_code,
        pr.purchasing_group_code,
        prId,
        vendor.currency,
        req.user?.id ?? null
      );
    const poId = Number(poInfo.lastInsertRowid);

    const pirStmt = db.prepare(
      'SELECT net_price FROM purchase_info_records WHERE vendor_code = ? AND material_code = ? AND plant_code = ? LIMIT 1'
    );
    const itemStmt = db.prepare(
      `INSERT INTO po_items (po_id, item_no, material_code, plant_code, storage_location_id, pr_item_id, quantity, uom, net_price, tax_rate, delivery_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let netTotal = 0;
    let taxTotal = 0;

    for (const pi of prItems) {
      const pir = pirStmt.get(vendor.code, pi.material_code, pi.plant_code) as { net_price: number } | undefined;
      const price = pir ? pir.net_price : pi.estimated_price;
      const lineNet = Number((pi.quantity * price).toFixed(2));
      const lineTax = Number((lineNet * (vendor.gst_rate / 100)).toFixed(2));
      netTotal += lineNet;
      taxTotal += lineTax;

      itemStmt.run(
        poId,
        pi.item_no,
        pi.material_code,
        pi.plant_code,
        pi.storage_location_id,
        pi.id,
        pi.quantity,
        pi.uom,
        price,
        vendor.gst_rate,
        pi.delivery_date
      );
      db.prepare(`UPDATE pr_items SET ordered_qty = quantity, status = 'ORDERED' WHERE id = ?`).run(pi.id);
    }

    db.prepare(
      'UPDATE purchase_orders SET total_net_value = ?, total_tax_value = ?, total_gross_value = ? WHERE id = ?'
    ).run(Number(netTotal.toFixed(2)), Number(taxTotal.toFixed(2)), Number((netTotal + taxTotal).toFixed(2)), poId);

    db.prepare(`UPDATE purchase_requisitions SET status = 'CONVERTED' WHERE id = ?`).run(prId);

    recordDocFlow({
      rootDocType: 'PR',
      rootDocNumber: pr.pr_number,
      precedingDocType: 'PR',
      precedingDocNumber: pr.pr_number,
      succeedingDocType: 'PO',
      succeedingDocNumber: poNumber,
    });

    recordAuditLog({
      user: req.user,
      tcode: 'ME59N',
      action: 'AUTO_CREATE_PO_FROM_PR',
      entityType: 'PURCHASE_ORDER',
      entityId: poId,
      documentNumber: poNumber,
      details: { prNumber: pr.pr_number, vendorCode: vendor.code },
    });

    return { poId, poNumber };
  });

  res.status(201).json(out);
});

// ME29N: Release / Approve or Reject / Cancel Purchase Order
router.post('/pos/:id/release', requireRole('ADMIN', 'APPROVER'), (req: AuthRequest, res) => {
  const poId = Number(req.params.id);
  const { decision } = req.body as { decision?: 'RELEASED' | 'REJECTED' | 'CANCELLED' };

  const po = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(poId) as
    | { id: number; po_number: string; release_status: string; status: string }
    | undefined;
  if (!po) {
    res.status(404).json({ error: 'Purchase Order not found.' });
    return;
  }

  const nextDecision = decision || 'RELEASED';
  if (nextDecision === 'CANCELLED') {
    const grCheck = db
      .prepare('SELECT SUM(received_qty) as rec FROM po_items WHERE po_id = ?')
      .get(poId) as { rec: number };
    if (grCheck.rec > 0) {
      res.status(400).json({ error: 'Cannot cancel PO after Goods Receipt has been posted. Reverse GR (102) first.' });
      return;
    }
    db.prepare(`UPDATE purchase_orders SET release_status = 'CANCELLED', status = 'CANCELLED' WHERE id = ?`).run(poId);
  } else {
    db.prepare(
      `UPDATE purchase_orders SET release_status = ?, released_by = ?, released_at = datetime('now') WHERE id = ?`
    ).run(nextDecision, req.user?.full_name || req.user?.username || 'Approver', poId);
  }

  recordAuditLog({
    user: req.user,
    tcode: 'ME29N',
    action: `PO_${nextDecision}`,
    entityType: 'PURCHASE_ORDER',
    entityId: poId,
    documentNumber: po.po_number,
  });

  res.json({ ok: true, releaseStatus: nextDecision });
});

export default router;
