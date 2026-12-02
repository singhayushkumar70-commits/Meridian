import { Router } from 'express';
import { db } from '../db.ts';
import { type AuthRequest, requireAuth, requireRole, recordAuditLog, runInTransaction } from '../auth.ts';

const router = Router();
router.use(requireAuth);

// MM03: List Materials with aggregated stock
router.get('/', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const typeFilter = String(req.query.type || '').trim();
  const rows = db
    .prepare(
      `SELECT m.*,
              COALESCE((SELECT SUM(mpd.stock_unrestricted) FROM material_plant_data mpd WHERE mpd.material_code = m.code), 0) as total_unrestricted,
              COALESCE((SELECT SUM(mpd.stock_quality) FROM material_plant_data mpd WHERE mpd.material_code = m.code), 0) as total_quality,
              COALESCE((SELECT SUM(mpd.stock_blocked) FROM material_plant_data mpd WHERE mpd.material_code = m.code), 0) as total_blocked,
              COALESCE((SELECT SUM(mpd.stock_value) FROM material_plant_data mpd WHERE mpd.material_code = m.code), 0) as total_value
       FROM materials m
       ORDER BY m.code ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    const matchesQ =
      !q ||
      String(r.code).toLowerCase().includes(q) ||
      String(r.description).toLowerCase().includes(q) ||
      String(r.material_group).toLowerCase().includes(q);
    const matchesType = !typeFilter || r.material_type === typeFilter;
    return matchesQ && matchesType;
  });

  res.json(filtered);
});

// MMBE: Stock Overview across Plants & Storage Locations
router.get('/stock-overview', (req, res) => {
  const materialCode = String(req.query.materialCode || '').trim();
  const plantCode = String(req.query.plantCode || '').trim();

  let sql = `
    SELECT mpd.*,
           m.description as material_description,
           m.material_type,
           m.base_uom,
           m.valuation_class,
           m.price_control,
           m.moving_avg_price,
           m.standard_price,
           m.is_blocked as material_blocked,
           p.name as plant_name,
           sl.code as sloc_code,
           sl.name as sloc_name,
           pg.name as purchasing_group_name
    FROM material_plant_data mpd
    JOIN materials m ON m.code = mpd.material_code
    JOIN plants p ON p.code = mpd.plant_code
    JOIN storage_locations sl ON sl.id = mpd.storage_location_id
    JOIN purchasing_groups pg ON pg.code = mpd.purchasing_group_code
    WHERE 1=1
  `;
  const params: string[] = [];
  if (materialCode) {
    sql += ' AND mpd.material_code = ?';
    params.push(materialCode);
  }
  if (plantCode) {
    sql += ' AND mpd.plant_code = ?';
    params.push(plantCode);
  }
  sql += ' ORDER BY mpd.material_code ASC, mpd.plant_code ASC, sl.code ASC';
  res.json(db.prepare(sql).all(...params));
});

// MB51: Material Movement History
router.get('/movements', (req, res) => {
  const materialCode = String(req.query.materialCode || '').trim();
  const movementType = String(req.query.movementType || '').trim();
  const plantCode = String(req.query.plantCode || '').trim();

  let sql = `
    SELECT mdi.*,
           md.mat_doc_number,
           md.doc_year,
           md.posting_date,
           md.movement_type,
           md.reference_doc,
           md.is_reversed,
           md.header_text,
           m.description as material_description,
           sl.code as sloc_code,
           sl.name as sloc_name,
           po.po_number
    FROM material_document_items mdi
    JOIN material_documents md ON md.id = mdi.mat_doc_id
    JOIN materials m ON m.code = mdi.material_code
    JOIN storage_locations sl ON sl.id = mdi.storage_location_id
    LEFT JOIN purchase_orders po ON po.id = md.po_id
    WHERE 1=1
  `;
  const params: string[] = [];
  if (materialCode) {
    sql += ' AND mdi.material_code = ?';
    params.push(materialCode);
  }
  if (movementType) {
    sql += ' AND md.movement_type = ?';
    params.push(movementType);
  }
  if (plantCode) {
    sql += ' AND mdi.plant_code = ?';
    params.push(plantCode);
  }
  sql += ' ORDER BY md.id DESC, mdi.item_no ASC';
  res.json(db.prepare(sql).all(...params));
});

// MM01: Create Material Master + Initial Plant/SLoc Extension
router.post('/', requireRole('ADMIN', 'BUYER', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const {
    code,
    description,
    materialType,
    materialGroup,
    baseUom,
    valuationClass,
    priceControl,
    standardPrice,
    movingAvgPrice,
    taxCode,
    plantCode,
    storageLocationId,
    purchasingGroupCode,
    reorderPoint,
    safetyStock,
  } = req.body as {
    code?: string;
    description?: string;
    materialType?: 'ROH' | 'HALB' | 'FERT' | 'HAWA' | 'NLAG';
    materialGroup?: string;
    baseUom?: string;
    valuationClass?: string;
    priceControl?: 'V' | 'S';
    standardPrice?: number;
    movingAvgPrice?: number;
    taxCode?: string;
    plantCode?: string;
    storageLocationId?: number;
    purchasingGroupCode?: string;
    reorderPoint?: number;
    safetyStock?: number;
  };

  if (!code || !description || !materialType || !materialGroup || !baseUom) {
    res.status(400).json({ error: 'Material code, description, type, group, and base UoM are required.' });
    return;
  }

  const cleanCode = code.trim().toUpperCase();
  const exists = db.prepare('SELECT code FROM materials WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: `Material ${cleanCode} already exists (MM01).` });
    return;
  }

  const stdPrice = Number(standardPrice ?? movingAvgPrice ?? 0);
  const movPrice = Number(movingAvgPrice ?? standardPrice ?? 0);

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO materials (code, description, material_type, material_group, base_uom, valuation_class, price_control, standard_price, moving_avg_price, tax_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cleanCode,
      description.trim(),
      materialType,
      materialGroup.trim().toUpperCase(),
      baseUom.trim().toUpperCase(),
      valuationClass || '3000',
      priceControl || 'V',
      stdPrice,
      movPrice,
      taxCode || 'V1'
    );

    if (plantCode && storageLocationId) {
      db.prepare(
        `INSERT INTO material_plant_data (material_code, plant_code, storage_location_id, purchasing_group_code, reorder_point, safety_stock)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        cleanCode,
        plantCode,
        storageLocationId,
        purchasingGroupCode || '001',
        Number(reorderPoint ?? 0),
        Number(safetyStock ?? 0)
      );
    }

    recordAuditLog({
      user: req.user,
      tcode: 'MM01',
      action: 'CREATE_MATERIAL',
      entityType: 'MATERIAL',
      entityId: cleanCode,
      details: { materialType, valuationClass: valuationClass || '3000', stdPrice, movPrice },
    });
  });

  res.status(201).json({ ok: true, code: cleanCode });
});

// MM02 / MM06: Update or Block Material
router.patch('/:code', requireRole('ADMIN', 'BUYER', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const matCode = req.params.code.toUpperCase();
  const existing = db.prepare('SELECT * FROM materials WHERE code = ?').get(matCode) as Record<string, string | number | null> | undefined;
  if (!existing) {
    res.status(404).json({ error: `Material ${matCode} not found.` });
    return;
  }

  const {
    description,
    materialGroup,
    baseUom,
    valuationClass,
    priceControl,
    standardPrice,
    movingAvgPrice,
    isBlocked,
  } = req.body as {
    description?: string;
    materialGroup?: string;
    baseUom?: string;
    valuationClass?: string;
    priceControl?: 'V' | 'S';
    standardPrice?: number;
    movingAvgPrice?: number;
    isBlocked?: boolean;
  };

  db.prepare(
    `UPDATE materials
     SET description = ?, material_group = ?, base_uom = ?, valuation_class = ?, price_control = ?, standard_price = ?, moving_avg_price = ?, is_blocked = ?
     WHERE code = ?`
  ).run(
    description ?? existing.description,
    materialGroup ?? existing.material_group,
    baseUom ?? existing.base_uom,
    valuationClass ?? existing.valuation_class,
    priceControl ?? existing.price_control,
    typeof standardPrice === 'number' ? standardPrice : existing.standard_price,
    typeof movingAvgPrice === 'number' ? movingAvgPrice : existing.moving_avg_price,
    typeof isBlocked === 'boolean' ? (isBlocked ? 1 : 0) : existing.is_blocked,
    matCode
  );

  recordAuditLog({
    user: req.user,
    tcode: typeof isBlocked === 'boolean' ? 'MM06' : 'MM02',
    action: typeof isBlocked === 'boolean' ? (isBlocked ? 'BLOCK_MATERIAL' : 'UNBLOCK_MATERIAL') : 'UPDATE_MATERIAL',
    entityType: 'MATERIAL',
    entityId: matCode,
  });

  res.json({ ok: true });
});

// MMSC: Extend Material to Plant & Storage Location
router.post('/extend', requireRole('ADMIN', 'BUYER', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const { materialCode, plantCode, storageLocationId, purchasingGroupCode, reorderPoint, safetyStock } = req.body as {
    materialCode?: string;
    plantCode?: string;
    storageLocationId?: number;
    purchasingGroupCode?: string;
    reorderPoint?: number;
    safetyStock?: number;
  };

  if (!materialCode || !plantCode || !storageLocationId) {
    res.status(400).json({ error: 'Material code, plant, and storage location are required.' });
    return;
  }

  const sloc = db
    .prepare('SELECT id FROM storage_locations WHERE id = ? AND plant_code = ?')
    .get(storageLocationId, plantCode);
  if (!sloc) {
    res.status(400).json({ error: 'Selected storage location does not belong to the chosen plant.' });
    return;
  }

  const dup = db
    .prepare(
      'SELECT id FROM material_plant_data WHERE material_code = ? AND plant_code = ? AND storage_location_id = ?'
    )
    .get(materialCode, plantCode, storageLocationId);
  if (dup) {
    res.status(409).json({ error: 'Material is already extended to this Plant and Storage Location.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO material_plant_data (material_code, plant_code, storage_location_id, purchasing_group_code, reorder_point, safety_stock)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      materialCode,
      plantCode,
      storageLocationId,
      purchasingGroupCode || '001',
      Number(reorderPoint ?? 0),
      Number(safetyStock ?? 0)
    );

  recordAuditLog({
    user: req.user,
    tcode: 'MMSC',
    action: 'EXTEND_SLOC',
    entityType: 'MATERIAL_PLANT_DATA',
    entityId: Number(info.lastInsertRowid),
    details: { materialCode, plantCode, storageLocationId },
  });

  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

export default router;
