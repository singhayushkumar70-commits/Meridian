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

function adjustMaterialStock(params: {
  materialCode: string;
  plantCode: string;
  storageLocationId: number;
  qtyDelta: number;
  valDelta: number;
  stockType?: 'UNRESTRICTED' | 'QUALITY' | 'BLOCKED';
  updateMovingAvg?: boolean;
  unitCost?: number;
}): { valuationClass: string; priceControl: string; standardPrice: number; movingAvgPrice: number } {
  const mat = db
    .prepare('SELECT code, valuation_class, price_control, standard_price, moving_avg_price, is_blocked FROM materials WHERE code = ?')
    .get(params.materialCode) as
    | {
        code: string;
        valuation_class: string;
        price_control: string;
        standard_price: number;
        moving_avg_price: number;
        is_blocked: number;
      }
    | undefined;
  if (!mat) throw new Error(`Material ${params.materialCode} not found.`);

  let mpd = db
    .prepare(
      'SELECT * FROM material_plant_data WHERE material_code = ? AND plant_code = ? AND storage_location_id = ?'
    )
    .get(params.materialCode, params.plantCode, params.storageLocationId) as
    | {
        id: number;
        stock_unrestricted: number;
        stock_quality: number;
        stock_blocked: number;
        stock_value: number;
      }
    | undefined;

  if (!mpd) {
    if (params.qtyDelta < 0) {
      throw new Error(
        `No stock record exists for ${params.materialCode} at Plant ${params.plantCode} / SLoc ID ${params.storageLocationId}.`
      );
    }
    const info = db
      .prepare(
        `INSERT INTO material_plant_data (material_code, plant_code, storage_location_id, purchasing_group_code)
         VALUES (?, ?, ?, '001')`
      )
      .run(params.materialCode, params.plantCode, params.storageLocationId);
    mpd = {
      id: Number(info.lastInsertRowid),
      stock_unrestricted: 0,
      stock_quality: 0,
      stock_blocked: 0,
      stock_value: 0,
    };
  }

  const stType = params.stockType || 'UNRESTRICTED';
  const currentBucket =
    stType === 'QUALITY' ? mpd.stock_quality : stType === 'BLOCKED' ? mpd.stock_blocked : mpd.stock_unrestricted;

  const nextBucket = Number((currentBucket + params.qtyDelta).toFixed(4));
  if (nextBucket < 0) {
    throw new Error(
      `Deficit of ${Math.abs(nextBucket)} ${stType} stock for ${params.materialCode} in Plant ${params.plantCode}. Available: ${currentBucket}.`
    );
  }

  const nextValue = Math.max(0, Number((mpd.stock_value + params.valDelta).toFixed(2)));
  const col =
    stType === 'QUALITY' ? 'stock_quality' : stType === 'BLOCKED' ? 'stock_blocked' : 'stock_unrestricted';

  db.prepare(`UPDATE material_plant_data SET ${col} = ?, stock_value = ? WHERE id = ?`).run(
    nextBucket,
    nextValue,
    mpd.id
  );

  // Recalculate Moving Average Price across all plants if V control and positive receipt
  if (params.updateMovingAvg && mat.price_control === 'V' && params.qtyDelta > 0) {
    const totals = db
      .prepare(
        'SELECT COALESCE(SUM(stock_unrestricted + stock_quality), 0) as qty, COALESCE(SUM(stock_value), 0) as val FROM material_plant_data WHERE material_code = ?'
      )
      .get(params.materialCode) as { qty: number; val: number };
    if (totals.qty > 0) {
      const nextMap = Number((totals.val / totals.qty).toFixed(2));
      db.prepare('UPDATE materials SET moving_avg_price = ? WHERE code = ?').run(nextMap, params.materialCode);
      mat.moving_avg_price = nextMap;
    }
  }

  return {
    valuationClass: mat.valuation_class,
    priceControl: mat.price_control,
    standardPrice: mat.standard_price,
    movingAvgPrice: mat.moving_avg_price,
  };
}

// List Material Documents (MB03)
router.get('/material-docs', (_req, res) => {
  const docs = db
    .prepare(
      `SELECT md.*, po.po_number
       FROM material_documents md
       LEFT JOIN purchase_orders po ON po.id = md.po_id
       ORDER BY md.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(`
    SELECT mdi.*, m.description as material_description, sl.code as sloc_code, sl.name as sloc_name,
           dsl.code as dest_sloc_code
    FROM material_document_items mdi
    JOIN materials m ON m.code = mdi.material_code
    JOIN storage_locations sl ON sl.id = mdi.storage_location_id
    LEFT JOIN storage_locations dsl ON dsl.id = mdi.dest_storage_location_id
    WHERE mdi.mat_doc_id = ?
    ORDER BY mdi.item_no ASC
  `);
  for (const d of docs) {
    d.items = itemStmt.all(Number(d.id));
  }
  res.json(docs);
});

// MIGO: Post Goods Movement (101, 102, 122, 201, 261, 301, 311, 561)
router.post('/migo', requireRole('ADMIN', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const {
    movementType,
    postingDate,
    poId,
    reservationId,
    headerText,
    items,
  } = req.body as {
    movementType?: '101' | '102' | '122' | '201' | '261' | '301' | '311' | '561';
    postingDate?: string;
    poId?: number | null;
    reservationId?: number | null;
    headerText?: string;
    items?: Array<{
      poItemId?: number;
      materialCode: string;
      plantCode: string;
      storageLocationId: number;
      destPlantCode?: string;
      destStorageLocationId?: number;
      quantity: number;
      batchNumber?: string;
      stockType?: 'UNRESTRICTED' | 'QUALITY' | 'BLOCKED';
      unitPrice?: number;
    }>;
  };

  if (!movementType || !items || items.length === 0) {
    res.status(400).json({ error: 'Movement type and at least one movement line item are required.' });
    return;
  }

  const postDate = postingDate || new Date().toISOString().slice(0, 10);

  const result = runInTransaction(() => {
    const matDocNumber = getNextNumber('MATDOC');
    const docYear = Number(postDate.slice(0, 4)) || 2026;

    let poRow: { id: number; po_number: string; company_code: string; release_status: string; status: string } | undefined;
    if (poId) {
      poRow = db
        .prepare('SELECT id, po_number, company_code, release_status, status FROM purchase_orders WHERE id = ?')
        .get(poId) as typeof poRow;
      if (!poRow) throw new Error('Referenced Purchase Order not found.');
      if (poRow.release_status !== 'RELEASED') {
        throw new Error(`Purchase Order ${poRow.po_number} is ${poRow.release_status}. Release PO (ME29N) before posting Goods Receipt.`);
      }
      if (poRow.status === 'CANCELLED') {
        throw new Error(`Purchase Order ${poRow.po_number} is cancelled.`);
      }
    }

    const mdInfo = db
      .prepare(
        `INSERT INTO material_documents (mat_doc_number, doc_year, posting_date, movement_type, po_id, reservation_id, reference_doc, header_text, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        matDocNumber,
        docYear,
        postDate,
        movementType,
        poId ?? null,
        reservationId ?? null,
        poRow ? poRow.po_number : headerText || movementType,
        headerText || `Movement ${movementType}`,
        req.user?.id ?? null
      );
    const matDocId = Number(mdInfo.lastInsertRowid);

    const insertItem = db.prepare(
      `INSERT INTO material_document_items (mat_doc_id, item_no, material_code, plant_code, storage_location_id, dest_plant_code, dest_storage_location_id, po_item_id, batch_number, quantity, uom, amount, debit_credit, stock_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const accLines: Array<{
      glAccountCode: string;
      debitCredit: 'D' | 'C';
      amount: number;
      itemText: string;
      clearingStatus?: 'OPEN' | 'CLEARED';
    }> = [];

    let accDocType: 'WE' | 'WA' | 'AB' = 'WE';

    items.forEach((it, idx) => {
      if (!it.quantity || it.quantity <= 0) {
        throw new Error('Movement quantity must be greater than zero.');
      }
      const mat = db
        .prepare('SELECT code, base_uom, valuation_class, price_control, standard_price, moving_avg_price, is_blocked FROM materials WHERE code = ?')
        .get(it.materialCode) as
        | {
            code: string;
            base_uom: string;
            valuation_class: string;
            price_control: string;
            standard_price: number;
            moving_avg_price: number;
            is_blocked: number;
          }
        | undefined;
      if (!mat) throw new Error(`Material ${it.materialCode} not found.`);
      if (mat.is_blocked === 1 && movementType === '101') {
        throw new Error(`Material ${it.materialCode} is blocked.`);
      }

      if (movementType === '101') {
        if (!poRow || !it.poItemId) {
          throw new Error('Movement 101 requires a valid Purchase Order and PO Item.');
        }
        const poItem = db.prepare('SELECT * FROM po_items WHERE id = ? AND po_id = ?').get(it.poItemId, poRow.id) as
          | { id: number; quantity: number; received_qty: number; net_price: number; material_code: string }
          | undefined;
        if (!poItem) throw new Error('PO Item does not belong to selected PO.');
        const openQty = Number((poItem.quantity - poItem.received_qty).toFixed(4));
        if (it.quantity > openQty + 0.0001) {
          throw new Error(`Over-delivery blocked: PO item open qty is ${openQty}, attempted GR is ${it.quantity}.`);
        }

        const grAmount = Number((it.quantity * poItem.net_price).toFixed(2));
        const invAmount =
          mat.price_control === 'S' ? Number((it.quantity * mat.standard_price).toFixed(2)) : grAmount;

        adjustMaterialStock({
          materialCode: mat.code,
          plantCode: it.plantCode,
          storageLocationId: it.storageLocationId,
          qtyDelta: it.quantity,
          valDelta: invAmount,
          stockType: it.stockType || 'UNRESTRICTED',
          updateMovingAvg: true,
        });

        // Update PO Item received_qty
        const newRecQty = Number((poItem.received_qty + it.quantity).toFixed(4));
        db.prepare('UPDATE po_items SET received_qty = ?, status = ? WHERE id = ?').run(
          newRecQty,
          newRecQty >= poItem.quantity ? 'RECEIVED' : 'PARTIAL',
          poItem.id
        );

        // Batch upsert if batchNumber provided
        if (it.batchNumber && it.batchNumber.trim()) {
          db.prepare(
            `INSERT INTO batches (batch_number, material_code, plant_code, storage_location_id, quantity, manufacture_date)
             VALUES (?, ?, ?, ?, ?, date('now'))
             ON CONFLICT(batch_number, material_code, plant_code, storage_location_id) DO UPDATE SET
               quantity = quantity + excluded.quantity`
          ).run(it.batchNumber.trim(), mat.code, it.plantCode, it.storageLocationId, it.quantity);
        }

        insertItem.run(
          matDocId,
          (idx + 1) * 10,
          mat.code,
          it.plantCode,
          it.storageLocationId,
          null,
          null,
          poItem.id,
          it.batchNumber || '',
          it.quantity,
          mat.base_uom,
          grAmount,
          'S',
          it.stockType || 'UNRESTRICTED'
        );

        const bsxAcc = getMappedGlAccount(mat.valuation_class, 'BSX');
        const wrxAcc = getMappedGlAccount(mat.valuation_class, 'WRX');
        accLines.push({ glAccountCode: bsxAcc, debitCredit: 'D', amount: invAmount, itemText: `BSX GR ${mat.code}` });
        accLines.push({ glAccountCode: wrxAcc, debitCredit: 'C', amount: grAmount, itemText: `WRX GR/IR ${poRow.po_number}` });

        if (Math.abs(invAmount - grAmount) > 0.01) {
          const prdAcc = getMappedGlAccount(mat.valuation_class, 'PRD');
          const diff = Number((grAmount - invAmount).toFixed(2));
          accLines.push({
            glAccountCode: prdAcc,
            debitCredit: diff > 0 ? 'D' : 'C',
            amount: Math.abs(diff),
            itemText: `PRD Std Price Variance ${mat.code}`,
          });
        }
      } else if (movementType === '122' || movementType === '102') {
        if (!poRow || !it.poItemId) throw new Error(`Movement ${movementType} requires a PO and PO item.`);
        const poItem = db.prepare('SELECT * FROM po_items WHERE id = ? AND po_id = ?').get(it.poItemId, poRow.id) as
          | { id: number; received_qty: number; invoiced_qty: number; net_price: number }
          | undefined;
        if (!poItem) throw new Error('PO item not found.');
        const returnable = Number((poItem.received_qty - poItem.invoiced_qty).toFixed(4));
        if (it.quantity > returnable + 0.0001) {
          throw new Error(
            `Cannot return/cancel ${it.quantity}. Uninvoiced received quantity is ${returnable}. Reverse invoice first if already invoiced.`
          );
        }
        const amount = Number((it.quantity * poItem.net_price).toFixed(2));
        adjustMaterialStock({
          materialCode: mat.code,
          plantCode: it.plantCode,
          storageLocationId: it.storageLocationId,
          qtyDelta: -it.quantity,
          valDelta: -amount,
          stockType: it.stockType || 'UNRESTRICTED',
        });
        const nextRec = Number((poItem.received_qty - it.quantity).toFixed(4));
        db.prepare('UPDATE po_items SET received_qty = ?, status = ? WHERE id = ?').run(
          nextRec,
          nextRec > 0 ? 'PARTIAL' : 'OPEN',
          poItem.id
        );
        insertItem.run(
          matDocId,
          (idx + 1) * 10,
          mat.code,
          it.plantCode,
          it.storageLocationId,
          null,
          null,
          poItem.id,
          it.batchNumber || '',
          it.quantity,
          mat.base_uom,
          amount,
          'H',
          it.stockType || 'UNRESTRICTED'
        );
        accDocType = 'AB';
        accLines.push({
          glAccountCode: getMappedGlAccount(mat.valuation_class, 'WRX'),
          debitCredit: 'D',
          amount,
          itemText: `Mvt ${movementType} GR/IR reversal`,
        });
        accLines.push({
          glAccountCode: getMappedGlAccount(mat.valuation_class, 'BSX'),
          debitCredit: 'C',
          amount,
          itemText: `Mvt ${movementType} Inventory reduction`,
        });
      } else if (movementType === '201' || movementType === '261') {
        const unitCost = mat.price_control === 'S' ? mat.standard_price : mat.moving_avg_price;
        const amount = Number((it.quantity * unitCost).toFixed(2));
        adjustMaterialStock({
          materialCode: mat.code,
          plantCode: it.plantCode,
          storageLocationId: it.storageLocationId,
          qtyDelta: -it.quantity,
          valDelta: -amount,
          stockType: 'UNRESTRICTED',
        });
        insertItem.run(
          matDocId,
          (idx + 1) * 10,
          mat.code,
          it.plantCode,
          it.storageLocationId,
          null,
          null,
          null,
          it.batchNumber || '',
          it.quantity,
          mat.base_uom,
          amount,
          'H',
          'UNRESTRICTED'
        );
        accDocType = 'WA';
        accLines.push({
          glAccountCode: getMappedGlAccount(mat.valuation_class, 'GBB'),
          debitCredit: 'D',
          amount,
          itemText: `GI Mvt ${movementType} Consumption ${mat.code}`,
        });
        accLines.push({
          glAccountCode: getMappedGlAccount(mat.valuation_class, 'BSX'),
          debitCredit: 'C',
          amount,
          itemText: `GI Mvt ${movementType} Inventory ${mat.code}`,
        });
      } else if (movementType === '301' || movementType === '311') {
        const destPlant = movementType === '311' ? it.plantCode : it.destPlantCode;
        const destSloc = it.destStorageLocationId;
        if (!destPlant || !destSloc) {
          throw new Error(`Movement ${movementType} requires destination plant and storage location.`);
        }
        const unitCost = mat.price_control === 'S' ? mat.standard_price : mat.moving_avg_price;
        const amount = Number((it.quantity * unitCost).toFixed(2));

        adjustMaterialStock({
          materialCode: mat.code,
          plantCode: it.plantCode,
          storageLocationId: it.storageLocationId,
          qtyDelta: -it.quantity,
          valDelta: -amount,
        });
        adjustMaterialStock({
          materialCode: mat.code,
          plantCode: destPlant,
          storageLocationId: destSloc,
          qtyDelta: it.quantity,
          valDelta: amount,
        });
        insertItem.run(
          matDocId,
          (idx + 1) * 10,
          mat.code,
          it.plantCode,
          it.storageLocationId,
          destPlant,
          destSloc,
          null,
          it.batchNumber || '',
          it.quantity,
          mat.base_uom,
          amount,
          'H',
          'UNRESTRICTED'
        );
      } else if (movementType === '561') {
        const unitCost = Number(it.unitPrice ?? (mat.price_control === 'S' ? mat.standard_price : mat.moving_avg_price));
        const amount = Number((it.quantity * unitCost).toFixed(2));
        adjustMaterialStock({
          materialCode: mat.code,
          plantCode: it.plantCode,
          storageLocationId: it.storageLocationId,
          qtyDelta: it.quantity,
          valDelta: amount,
          updateMovingAvg: true,
        });
        insertItem.run(
          matDocId,
          (idx + 1) * 10,
          mat.code,
          it.plantCode,
          it.storageLocationId,
          null,
          null,
          null,
          it.batchNumber || '',
          it.quantity,
          mat.base_uom,
          amount,
          'S',
          'UNRESTRICTED'
        );
        accLines.push({
          glAccountCode: getMappedGlAccount(mat.valuation_class, 'BSX'),
          debitCredit: 'D',
          amount,
          itemText: `Initial Stock Entry 561 ${mat.code}`,
        });
        accLines.push({
          glAccountCode: getMappedGlAccount(mat.valuation_class, 'INV'),
          debitCredit: 'C',
          amount,
          itemText: `Initial Stock Offset 561 ${mat.code}`,
        });
      }
    });

    // Update PO header status if PO linked
    if (poRow) {
      const poItemsAll = db.prepare('SELECT quantity, received_qty FROM po_items WHERE po_id = ?').all(poRow.id) as Array<{
        quantity: number;
        received_qty: number;
      }>;
      const totalOrdered = poItemsAll.reduce((s, r) => s + r.quantity, 0);
      const totalRec = poItemsAll.reduce((s, r) => s + r.received_qty, 0);
      const nextPoStatus =
        totalRec <= 0 ? 'OPEN' : totalRec >= totalOrdered - 0.0001 ? 'FULLY_RECEIVED' : 'PARTIALLY_RECEIVED';
      db.prepare('UPDATE purchase_orders SET status = ? WHERE id = ?').run(nextPoStatus, poRow.id);

      const root = findRootDoc('PO', poRow.po_number);
      recordDocFlow({
        rootDocType: root.rootDocType,
        rootDocNumber: root.rootDocNumber,
        precedingDocType: 'PO',
        precedingDocNumber: poRow.po_number,
        succeedingDocType: 'MATDOC',
        succeedingDocNumber: matDocNumber,
      });
    }

    // Update reservation if provided
    if (reservationId) {
      const issuedQtyTotal = items.reduce((s, i) => s + i.quantity, 0);
      const resRow = db.prepare('SELECT quantity, issued_qty FROM reservations WHERE id = ?').get(reservationId) as
        | { quantity: number; issued_qty: number }
        | undefined;
      if (resRow) {
        const nextIssued = resRow.issued_qty + issuedQtyTotal;
        db.prepare('UPDATE reservations SET issued_qty = ?, status = ? WHERE id = ?').run(
          nextIssued,
          nextIssued >= resRow.quantity ? 'COMPLETED' : 'PARTIAL',
          reservationId
        );
      }
    }

    let accDoc: { id: number; accDocNumber: string } | null = null;
    if (accLines.length > 0) {
      accDoc = postAccountingDocument({
        companyCode: poRow?.company_code || '1000',
        postingDate: postDate,
        docType: accDocType,
        referenceDocType: 'MATDOC',
        referenceDocNumber: matDocNumber,
        headerText: `MIGO ${movementType} (${matDocNumber})`,
        lines: accLines,
        userId: req.user?.id,
      });

      const root = findRootDoc('MATDOC', matDocNumber);
      recordDocFlow({
        rootDocType: root.rootDocType,
        rootDocNumber: root.rootDocNumber,
        precedingDocType: 'MATDOC',
        precedingDocNumber: matDocNumber,
        succeedingDocType: 'ACCDOC',
        succeedingDocNumber: accDoc.accDocNumber,
      });
    }

    recordAuditLog({
      user: req.user,
      tcode: 'MIGO',
      action: `MOVEMENT_${movementType}`,
      entityType: 'MATERIAL_DOCUMENT',
      entityId: matDocId,
      documentNumber: matDocNumber,
      details: { movementType, poNumber: poRow?.po_number, accDocNumber: accDoc?.accDocNumber },
    });

    return { matDocId, matDocNumber, accDocNumber: accDoc?.accDocNumber ?? null };
  });

  res.status(201).json(result);
});

// MBST: Reverse a Material Document (e.g. 101 -> 102)
router.post('/material-docs/:id/reverse', requireRole('ADMIN', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const matDocId = Number(req.params.id);

  const out = runInTransaction(() => {
    const orig = db.prepare('SELECT * FROM material_documents WHERE id = ?').get(matDocId) as
      | {
          id: number;
          mat_doc_number: string;
          movement_type: string;
          po_id: number | null;
          is_reversed: number;
        }
      | undefined;
    if (!orig) throw new Error('Material document not found.');
    if (orig.is_reversed === 1) throw new Error(`Document ${orig.mat_doc_number} is already reversed.`);
    if (orig.movement_type !== '101') {
      throw new Error('Only Movement 101 Goods Receipts can be reversed via MBST in this workflow.');
    }

    const items = db.prepare('SELECT * FROM material_document_items WHERE mat_doc_id = ?').all(matDocId) as Array<{
      id: number;
      item_no: number;
      material_code: string;
      plant_code: string;
      storage_location_id: number;
      po_item_id: number | null;
      quantity: number;
      uom: string;
      amount: number;
    }>;

    const revNumber = getNextNumber('MATDOC');
    const postDate = new Date().toISOString().slice(0, 10);
    const revInfo = db
      .prepare(
        `INSERT INTO material_documents (mat_doc_number, doc_year, posting_date, movement_type, po_id, reference_doc, reversed_doc_id, header_text, created_by)
         VALUES (?, ?, ?, '102', ?, ?, ?, ?, ?)`
      )
      .run(
        revNumber,
        Number(postDate.slice(0, 4)),
        postDate,
        orig.po_id,
        orig.mat_doc_number,
        orig.id,
        `Reversal of ${orig.mat_doc_number}`,
        req.user?.id ?? null
      );
    const revId = Number(revInfo.lastInsertRowid);

    const accLines: Array<{ glAccountCode: string; debitCredit: 'D' | 'C'; amount: number; itemText: string }> = [];

    for (const it of items) {
      if (it.po_item_id) {
        const poItem = db.prepare('SELECT received_qty, invoiced_qty FROM po_items WHERE id = ?').get(it.po_item_id) as {
          received_qty: number;
          invoiced_qty: number;
        };
        if (poItem.received_qty - it.quantity < poItem.invoiced_qty) {
          throw new Error('Cannot reverse GR because supplier invoice has already been posted. Reverse Invoice (MR8M) first.');
        }
        const nextRec = Number((poItem.received_qty - it.quantity).toFixed(4));
        db.prepare('UPDATE po_items SET received_qty = ?, status = ? WHERE id = ?').run(
          nextRec,
          nextRec > 0 ? 'PARTIAL' : 'OPEN',
          it.po_item_id
        );
      }

      const matInfo = adjustMaterialStock({
        materialCode: it.material_code,
        plantCode: it.plant_code,
        storageLocationId: it.storage_location_id,
        qtyDelta: -it.quantity,
        valDelta: -it.amount,
      });

      db.prepare(
        `INSERT INTO material_document_items (mat_doc_id, item_no, material_code, plant_code, storage_location_id, po_item_id, quantity, uom, amount, debit_credit, stock_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'H', 'UNRESTRICTED')`
      ).run(revId, it.item_no, it.material_code, it.plant_code, it.storage_location_id, it.po_item_id, it.quantity, it.uom, it.amount);

      accLines.push({
        glAccountCode: getMappedGlAccount(matInfo.valuationClass, 'WRX'),
        debitCredit: 'D',
        amount: it.amount,
        itemText: `Reversal GR/IR ${orig.mat_doc_number}`,
      });
      accLines.push({
        glAccountCode: getMappedGlAccount(matInfo.valuationClass, 'BSX'),
        debitCredit: 'C',
        amount: it.amount,
        itemText: `Reversal Inventory ${it.material_code}`,
      });
    }

    db.prepare('UPDATE material_documents SET is_reversed = 1 WHERE id = ?').run(orig.id);

    if (orig.po_id) {
      const poItemsAll = db.prepare('SELECT quantity, received_qty FROM po_items WHERE po_id = ?').all(orig.po_id) as Array<{
        quantity: number;
        received_qty: number;
      }>;
      const totRec = poItemsAll.reduce((s, r) => s + r.received_qty, 0);
      const totOrd = poItemsAll.reduce((s, r) => s + r.quantity, 0);
      db.prepare('UPDATE purchase_orders SET status = ? WHERE id = ?').run(
        totRec <= 0 ? 'OPEN' : totRec >= totOrd ? 'FULLY_RECEIVED' : 'PARTIALLY_RECEIVED',
        orig.po_id
      );
    }

    const accDoc = postAccountingDocument({
      companyCode: '1000',
      postingDate: postDate,
      docType: 'AB',
      referenceDocType: 'MATDOC',
      referenceDocNumber: revNumber,
      headerText: `MBST Reversal of ${orig.mat_doc_number}`,
      lines: accLines,
      userId: req.user?.id,
    });

    recordAuditLog({
      user: req.user,
      tcode: 'MBST',
      action: 'REVERSE_MATDOC',
      entityType: 'MATERIAL_DOCUMENT',
      entityId: revId,
      documentNumber: revNumber,
      details: { reversedDoc: orig.mat_doc_number, accDocNumber: accDoc.accDocNumber },
    });

    return { revNumber, accDocNumber: accDoc.accDocNumber };
  });

  res.json(out);
});

// --- RESERVATIONS (MB21) ---
router.get('/reservations', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT r.*, m.description as material_description, m.base_uom, p.name as plant_name, sl.code as sloc_code
       FROM reservations r
       JOIN materials m ON m.code = r.material_code
       JOIN plants p ON p.code = r.plant_code
       JOIN storage_locations sl ON sl.id = r.storage_location_id
       ORDER BY r.id DESC`
    )
    .all();
  res.json(rows);
});

router.post('/reservations', requireRole('ADMIN', 'WAREHOUSE', 'BUYER'), (req: AuthRequest, res) => {
  const { materialCode, plantCode, storageLocationId, costCenter, quantity, requiredDate, movementType } = req.body as {
    materialCode?: string;
    plantCode?: string;
    storageLocationId?: number;
    costCenter?: string;
    quantity?: number;
    requiredDate?: string;
    movementType?: string;
  };
  if (!materialCode || !plantCode || !storageLocationId || !quantity || quantity <= 0) {
    res.status(400).json({ error: 'Material, plant, storage location, and positive quantity are required.' });
    return;
  }
  const reservationNumber = getNextNumber('RES');
  const info = db
    .prepare(
      `INSERT INTO reservations (reservation_number, material_code, plant_code, storage_location_id, cost_center, quantity, required_date, movement_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      reservationNumber,
      materialCode,
      plantCode,
      storageLocationId,
      costCenter || 'CC-PROD-100',
      quantity,
      requiredDate || new Date().toISOString().slice(0, 10),
      movementType || '201'
    );
  recordAuditLog({
    user: req.user,
    tcode: 'MB21',
    action: 'CREATE_RESERVATION',
    entityType: 'RESERVATION',
    entityId: Number(info.lastInsertRowid),
    documentNumber: reservationNumber,
  });
  res.status(201).json({ id: Number(info.lastInsertRowid), reservationNumber });
});

// --- PHYSICAL INVENTORY & CYCLE COUNTING (MI01 / MI04 / MI07) ---
router.get('/physical-inventory', (_req, res) => {
  const docs = db
    .prepare(
      `SELECT pi.*, p.name as plant_name, sl.code as sloc_code, sl.name as sloc_name
       FROM physical_inventory_docs pi
       JOIN plants p ON p.code = pi.plant_code
       JOIN storage_locations sl ON sl.id = pi.storage_location_id
       ORDER BY pi.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(`
    SELECT pii.*, m.description as material_description, m.base_uom
    FROM physical_inventory_items pii
    JOIN materials m ON m.code = pii.material_code
    WHERE pii.pi_doc_id = ?
    ORDER BY pii.item_no ASC
  `);
  for (const d of docs) {
    d.items = itemStmt.all(Number(d.id));
  }
  res.json(docs);
});

router.post('/physical-inventory', requireRole('ADMIN', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const { plantCode, storageLocationId, countDate, isCycleCount, materialCodes } = req.body as {
    plantCode?: string;
    storageLocationId?: number;
    countDate?: string;
    isCycleCount?: boolean;
    materialCodes?: string[];
  };

  if (!plantCode || !storageLocationId) {
    res.status(400).json({ error: 'Plant and storage location are required.' });
    return;
  }

  const out = runInTransaction(() => {
    const piDocNumber = getNextNumber('PID');
    const info = db
      .prepare(
        `INSERT INTO physical_inventory_docs (pi_doc_number, plant_code, storage_location_id, count_date, is_cycle_count, status)
         VALUES (?, ?, ?, ?, ?, 'CREATED')`
      )
      .run(
        piDocNumber,
        plantCode,
        storageLocationId,
        countDate || new Date().toISOString().slice(0, 10),
        isCycleCount ? 1 : 0
      );
    const piDocId = Number(info.lastInsertRowid);

    const stockRows = db
      .prepare('SELECT material_code, stock_unrestricted FROM material_plant_data WHERE plant_code = ? AND storage_location_id = ?')
      .all(plantCode, storageLocationId) as Array<{ material_code: string; stock_unrestricted: number }>;

    const targetRows =
      materialCodes && materialCodes.length > 0
        ? stockRows.filter((r) => materialCodes.includes(r.material_code))
        : stockRows;

    if (targetRows.length === 0) {
      throw new Error('No materials found in the selected Plant / Storage Location for physical inventory.');
    }

    const itemStmt = db.prepare(
      'INSERT INTO physical_inventory_items (pi_doc_id, item_no, material_code, book_qty) VALUES (?, ?, ?, ?)'
    );
    targetRows.forEach((r, idx) => {
      itemStmt.run(piDocId, (idx + 1) * 10, r.material_code, r.stock_unrestricted);
    });

    recordAuditLog({
      user: req.user,
      tcode: 'MI01',
      action: 'CREATE_PI_DOC',
      entityType: 'PHYSICAL_INVENTORY',
      entityId: piDocId,
      documentNumber: piDocNumber,
    });
    return { id: piDocId, piDocNumber };
  });

  res.status(201).json(out);
});

// MI04: Enter Physical Counts
router.post('/physical-inventory/:id/count', requireRole('ADMIN', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const piId = Number(req.params.id);
  const { counts } = req.body as { counts?: Array<{ itemId: number; countedQty: number }> };
  if (!counts || counts.length === 0) {
    res.status(400).json({ error: 'Counted quantities are required.' });
    return;
  }

  runInTransaction(() => {
    const doc = db.prepare('SELECT * FROM physical_inventory_docs WHERE id = ?').get(piId) as
      | { id: number; pi_doc_number: string; status: string }
      | undefined;
    if (!doc) throw new Error('Physical inventory document not found.');
    if (doc.status === 'POSTED') throw new Error('Physical inventory differences already posted.');

    for (const c of counts) {
      const item = db
        .prepare(
          `SELECT pii.*, m.moving_avg_price, m.standard_price, m.price_control
           FROM physical_inventory_items pii
           JOIN materials m ON m.code = pii.material_code
           WHERE pii.id = ? AND pii.pi_doc_id = ?`
        )
        .get(c.itemId, piId) as
        | { id: number; book_qty: number; moving_avg_price: number; standard_price: number; price_control: string }
        | undefined;
      if (!item) throw new Error(`PI item ${c.itemId} not found.`);
      const varianceQty = Number((c.countedQty - item.book_qty).toFixed(4));
      const unitCost = item.price_control === 'S' ? item.standard_price : item.moving_avg_price;
      const varianceValue = Number((varianceQty * unitCost).toFixed(2));
      db.prepare(
        'UPDATE physical_inventory_items SET counted_qty = ?, variance_qty = ?, variance_value = ? WHERE id = ?'
      ).run(c.countedQty, varianceQty, varianceValue, item.id);
    }

    db.prepare(`UPDATE physical_inventory_docs SET status = 'COUNTED' WHERE id = ?`).run(piId);
    recordAuditLog({
      user: req.user,
      tcode: 'MI04',
      action: 'ENTER_PI_COUNT',
      entityType: 'PHYSICAL_INVENTORY',
      entityId: piId,
      documentNumber: doc.pi_doc_number,
    });
  });

  res.json({ ok: true });
});

// MI07: Post Physical Inventory Differences (701 Gain / 702 Loss)
router.post('/physical-inventory/:id/post', requireRole('ADMIN', 'WAREHOUSE', 'FINANCE'), (req: AuthRequest, res) => {
  const piId = Number(req.params.id);

  const out = runInTransaction(() => {
    const doc = db.prepare('SELECT * FROM physical_inventory_docs WHERE id = ?').get(piId) as
      | { id: number; pi_doc_number: string; plant_code: string; storage_location_id: number; status: string }
      | undefined;
    if (!doc) throw new Error('Physical inventory document not found.');
    if (doc.status !== 'COUNTED') throw new Error('Physical inventory must be COUNTED (MI04) before posting differences.');

    const items = db
      .prepare('SELECT * FROM physical_inventory_items WHERE pi_doc_id = ?')
      .all(piId) as Array<{
      id: number;
      item_no: number;
      material_code: string;
      variance_qty: number;
      variance_value: number;
    }>;

    const accLines: Array<{ glAccountCode: string; debitCredit: 'D' | 'C'; amount: number; itemText: string }> = [];
    const postDate = new Date().toISOString().slice(0, 10);
    let matDocNumber: string | null = null;

    const diffItems = items.filter((i) => Math.abs(i.variance_qty) > 0.0001);
    if (diffItems.length > 0) {
      matDocNumber = getNextNumber('MATDOC');
      const mdInfo = db
        .prepare(
          `INSERT INTO material_documents (mat_doc_number, doc_year, posting_date, movement_type, reference_doc, header_text, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          matDocNumber,
          Number(postDate.slice(0, 4)),
          postDate,
          diffItems[0].variance_qty > 0 ? '701' : '702',
          doc.pi_doc_number,
          `PI Adjustment ${doc.pi_doc_number}`,
          req.user?.id ?? null
        );
      const mdId = Number(mdInfo.lastInsertRowid);

      for (const it of diffItems) {
        const matInfo = adjustMaterialStock({
          materialCode: it.material_code,
          plantCode: doc.plant_code,
          storageLocationId: doc.storage_location_id,
          qtyDelta: it.variance_qty,
          valDelta: it.variance_value,
        });
        const absQty = Math.abs(it.variance_qty);
        const absVal = Math.abs(it.variance_value);

        db.prepare(
          `INSERT INTO material_document_items (mat_doc_id, item_no, material_code, plant_code, storage_location_id, quantity, uom, amount, debit_credit, stock_type)
           VALUES (?, ?, ?, ?, ?, ?, 'EA', ?, ?, 'UNRESTRICTED')`
        ).run(
          mdId,
          it.item_no,
          it.material_code,
          doc.plant_code,
          doc.storage_location_id,
          absQty,
          absVal,
          it.variance_qty > 0 ? 'S' : 'H'
        );

        const bsxAcc = getMappedGlAccount(matInfo.valuationClass, 'BSX');
        const invAcc = getMappedGlAccount(matInfo.valuationClass, 'INV');
        if (it.variance_qty > 0) {
          accLines.push({ glAccountCode: bsxAcc, debitCredit: 'D', amount: absVal, itemText: `701 PI Gain ${it.material_code}` });
          accLines.push({ glAccountCode: invAcc, debitCredit: 'C', amount: absVal, itemText: `701 PI Gain Offset` });
        } else {
          accLines.push({ glAccountCode: invAcc, debitCredit: 'D', amount: absVal, itemText: `702 PI Loss ${it.material_code}` });
          accLines.push({ glAccountCode: bsxAcc, debitCredit: 'C', amount: absVal, itemText: `702 PI Loss Inventory` });
        }
      }
    }

    let accDocNumber: string | null = null;
    if (accLines.length > 0) {
      const acc = postAccountingDocument({
        companyCode: '1000',
        postingDate: postDate,
        docType: 'WI',
        referenceDocType: 'PHYSICAL_INV',
        referenceDocNumber: doc.pi_doc_number,
        headerText: `MI07 PI Variance ${doc.pi_doc_number}`,
        lines: accLines,
        userId: req.user?.id,
      });
      accDocNumber = acc.accDocNumber;
    }

    db.prepare(`UPDATE physical_inventory_docs SET status = 'POSTED' WHERE id = ?`).run(piId);
    recordAuditLog({
      user: req.user,
      tcode: 'MI07',
      action: 'POST_PI_DIFFERENCES',
      entityType: 'PHYSICAL_INVENTORY',
      entityId: piId,
      documentNumber: doc.pi_doc_number,
      details: { matDocNumber, accDocNumber },
    });

    return { ok: true, matDocNumber, accDocNumber };
  });

  res.json(out);
});

// Batch Management (MSC1N)
router.get('/batches', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT b.*, m.description as material_description, p.name as plant_name, sl.code as sloc_code
       FROM batches b
       JOIN materials m ON m.code = b.material_code
       JOIN plants p ON p.code = b.plant_code
       JOIN storage_locations sl ON sl.id = b.storage_location_id
       ORDER BY b.id DESC`
    )
    .all();
  res.json(rows);
});

router.post('/batches', requireRole('ADMIN', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const { batchNumber, materialCode, plantCode, storageLocationId, manufactureDate, expiryDate } = req.body as {
    batchNumber?: string;
    materialCode?: string;
    plantCode?: string;
    storageLocationId?: number;
    manufactureDate?: string;
    expiryDate?: string;
  };
  if (!batchNumber || !materialCode || !plantCode || !storageLocationId) {
    res.status(400).json({ error: 'Batch number, material, plant, and storage location are required.' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO batches (batch_number, material_code, plant_code, storage_location_id, quantity, manufacture_date, expiry_date)
       VALUES (?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(batch_number, material_code, plant_code, storage_location_id) DO UPDATE SET
         manufacture_date = excluded.manufacture_date,
         expiry_date = excluded.expiry_date`
    )
    .run(batchNumber.trim(), materialCode, plantCode, storageLocationId, manufactureDate || null, expiryDate || null);

  recordAuditLog({
    user: req.user,
    tcode: 'MSC1N',
    action: 'CREATE_BATCH',
    entityType: 'BATCH',
    entityId: Number(info.lastInsertRowid),
    documentNumber: batchNumber.trim(),
  });
  res.status(201).json({ ok: true });
});

export default router;
