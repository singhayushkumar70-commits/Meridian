import { Router } from 'express';
import { db } from '../db.ts';
import { type AuthRequest, requireAuth, requireRole, recordAuditLog } from '../auth.ts';

const router = Router();
router.use(requireAuth);

// Overview bundle for Enterprise Structure
router.get('/structure', (_req, res) => {
  const companyCodes = db.prepare('SELECT * FROM company_codes ORDER BY code').all();
  const plants = db
    .prepare(
      `SELECT p.*, cc.name as company_name FROM plants p
       JOIN company_codes cc ON cc.code = p.company_code ORDER BY p.code`
    )
    .all();
  const storageLocations = db
    .prepare(
      `SELECT sl.*, p.name as plant_name FROM storage_locations sl
       JOIN plants p ON p.code = sl.plant_code ORDER BY sl.plant_code, sl.code`
    )
    .all();
  const purchasingOrgs = db
    .prepare(
      `SELECT po.*, cc.name as company_name FROM purchasing_orgs po
       JOIN company_codes cc ON cc.code = po.company_code ORDER BY po.code`
    )
    .all();
  const orgPlantAssignments = db
    .prepare(
      `SELECT pop.*, po.name as purchasing_org_name, p.name as plant_name
       FROM purchasing_org_plants pop
       JOIN purchasing_orgs po ON po.code = pop.purchasing_org_code
       JOIN plants p ON p.code = pop.plant_code
       ORDER BY pop.purchasing_org_code, pop.plant_code`
    )
    .all();
  const purchasingGroups = db.prepare('SELECT * FROM purchasing_groups ORDER BY code').all();
  res.json({
    companyCodes,
    plants,
    storageLocations,
    purchasingOrgs,
    orgPlantAssignments,
    purchasingGroups,
  });
});

// OX02: Create Company Code
router.post('/company-codes', requireRole('ADMIN'), (req: AuthRequest, res) => {
  const { code, name, city, country, currency, fiscalYearVariant } = req.body as Record<string, string>;
  if (!code || !name || !city || !country) {
    res.status(400).json({ error: 'Code, name, city, and country are required.' });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const exists = db.prepare('SELECT code FROM company_codes WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: `Company code ${cleanCode} already exists.` });
    return;
  }
  db.prepare(
    'INSERT INTO company_codes (code, name, city, country, currency, fiscal_year_variant) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(cleanCode, name.trim(), city.trim(), country.trim().toUpperCase(), (currency || 'USD').toUpperCase(), fiscalYearVariant || 'K4');

  recordAuditLog({ user: req.user, tcode: 'OX02', action: 'CREATE', entityType: 'COMPANY_CODE', entityId: cleanCode });
  res.status(201).json({ ok: true, code: cleanCode });
});

// OX10: Create Plant
router.post('/plants', requireRole('ADMIN'), (req: AuthRequest, res) => {
  const { code, name, companyCode, city, country } = req.body as Record<string, string>;
  if (!code || !name || !companyCode || !city || !country) {
    res.status(400).json({ error: 'Plant code, name, company code, city, and country are required.' });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const cc = db.prepare('SELECT code FROM company_codes WHERE code = ?').get(companyCode);
  if (!cc) {
    res.status(400).json({ error: `Company code ${companyCode} does not exist.` });
    return;
  }
  const exists = db.prepare('SELECT code FROM plants WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: `Plant ${cleanCode} already exists.` });
    return;
  }
  db.prepare('INSERT INTO plants (code, name, company_code, city, country) VALUES (?, ?, ?, ?, ?)').run(
    cleanCode,
    name.trim(),
    companyCode,
    city.trim(),
    country.trim().toUpperCase()
  );
  recordAuditLog({ user: req.user, tcode: 'OX10', action: 'CREATE', entityType: 'PLANT', entityId: cleanCode });
  res.status(201).json({ ok: true, code: cleanCode });
});

// OX09: Create Storage Location
router.post('/storage-locations', requireRole('ADMIN', 'WAREHOUSE'), (req: AuthRequest, res) => {
  const { plantCode, code, name } = req.body as Record<string, string>;
  if (!plantCode || !code || !name) {
    res.status(400).json({ error: 'Plant code, storage location code, and name are required.' });
    return;
  }
  const plant = db.prepare('SELECT code FROM plants WHERE code = ?').get(plantCode);
  if (!plant) {
    res.status(400).json({ error: `Plant ${plantCode} does not exist.` });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const dup = db
    .prepare('SELECT id FROM storage_locations WHERE plant_code = ? AND code = ?')
    .get(plantCode, cleanCode);
  if (dup) {
    res.status(409).json({ error: `Storage location ${cleanCode} already exists in Plant ${plantCode}.` });
    return;
  }
  const info = db
    .prepare('INSERT INTO storage_locations (plant_code, code, name) VALUES (?, ?, ?)')
    .run(plantCode, cleanCode, name.trim());
  recordAuditLog({
    user: req.user,
    tcode: 'OX09',
    action: 'CREATE',
    entityType: 'STORAGE_LOCATION',
    entityId: `${plantCode}/${cleanCode}`,
  });
  res.status(201).json({ id: Number(info.lastInsertRowid), plantCode, code: cleanCode });
});

// OX08: Create Purchasing Organization
router.post('/purchasing-orgs', requireRole('ADMIN'), (req: AuthRequest, res) => {
  const { code, name, companyCode } = req.body as Record<string, string>;
  if (!code || !name || !companyCode) {
    res.status(400).json({ error: 'Purchasing Org code, name, and company code are required.' });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const exists = db.prepare('SELECT code FROM purchasing_orgs WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: `Purchasing Org ${cleanCode} already exists.` });
    return;
  }
  db.prepare('INSERT INTO purchasing_orgs (code, name, company_code) VALUES (?, ?, ?)').run(
    cleanCode,
    name.trim(),
    companyCode
  );
  recordAuditLog({ user: req.user, tcode: 'OX08', action: 'CREATE', entityType: 'PURCHASING_ORG', entityId: cleanCode });
  res.status(201).json({ ok: true, code: cleanCode });
});

// OX01 / OX17: Assign Purchasing Org to Plant
router.post('/assignments', requireRole('ADMIN'), (req: AuthRequest, res) => {
  const { purchasingOrgCode, plantCode } = req.body as Record<string, string>;
  if (!purchasingOrgCode || !plantCode) {
    res.status(400).json({ error: 'Purchasing Organization and Plant are required.' });
    return;
  }
  const exists = db
    .prepare('SELECT 1 FROM purchasing_org_plants WHERE purchasing_org_code = ? AND plant_code = ?')
    .get(purchasingOrgCode, plantCode);
  if (exists) {
    res.status(409).json({ error: 'Assignment already exists.' });
    return;
  }
  db.prepare('INSERT INTO purchasing_org_plants (purchasing_org_code, plant_code) VALUES (?, ?)').run(
    purchasingOrgCode,
    plantCode
  );
  recordAuditLog({
    user: req.user,
    tcode: 'OX17',
    action: 'ASSIGN',
    entityType: 'ORG_ASSIGNMENT',
    entityId: `${purchasingOrgCode}->${plantCode}`,
  });
  res.status(201).json({ ok: true });
});

// OME4: Create Purchasing Group
router.post('/purchasing-groups', requireRole('ADMIN', 'BUYER'), (req: AuthRequest, res) => {
  const { code, name, buyerName, email, phone } = req.body as Record<string, string>;
  if (!code || !name || !buyerName) {
    res.status(400).json({ error: 'Purchasing group code, name, and buyer name are required.' });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const exists = db.prepare('SELECT code FROM purchasing_groups WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: `Purchasing group ${cleanCode} already exists.` });
    return;
  }
  db.prepare('INSERT INTO purchasing_groups (code, name, buyer_name, email, phone) VALUES (?, ?, ?, ?, ?)').run(
    cleanCode,
    name.trim(),
    buyerName.trim(),
    (email || '').trim(),
    (phone || '').trim()
  );
  recordAuditLog({ user: req.user, tcode: 'OME4', action: 'CREATE', entityType: 'PURCHASING_GROUP', entityId: cleanCode });
  res.status(201).json({ ok: true, code: cleanCode });
});

// XK01 / XK02 / XK03: Vendor Master
router.get('/vendors', (req, res) => {
  const search = String(req.query.q || '').trim().toLowerCase();
  const rows = db
    .prepare(
      `SELECT v.*,
              COALESCE((SELECT SUM(si.gross_amount - si.paid_amount) FROM supplier_invoices si WHERE si.vendor_code = v.code AND si.status IN ('POSTED', 'BLOCKED', 'PARTIALLY_PAID')), 0) as open_payable
       FROM vendors v
       ORDER BY v.code ASC`
    )
    .all() as Array<Record<string, unknown>>;

  if (!search) {
    res.json(rows);
    return;
  }
  res.json(
    rows.filter(
      (r) =>
        String(r.code).toLowerCase().includes(search) ||
        String(r.name).toLowerCase().includes(search) ||
        String(r.city).toLowerCase().includes(search)
    )
  );
});

router.post('/vendors', requireRole('ADMIN', 'BUYER', 'FINANCE'), (req: AuthRequest, res) => {
  const {
    code,
    name,
    companyCode,
    purchasingOrgCode,
    taxId,
    gstRate,
    paymentTerms,
    currency,
    reconciliationAccount,
    street,
    city,
    country,
  } = req.body as {
    code?: string;
    name?: string;
    companyCode?: string;
    purchasingOrgCode?: string;
    taxId?: string;
    gstRate?: number;
    paymentTerms?: string;
    currency?: string;
    reconciliationAccount?: string;
    street?: string;
    city?: string;
    country?: string;
  };

  if (!code || !name || !city || !country) {
    res.status(400).json({ error: 'Vendor code, name, city, and country are required.' });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const exists = db.prepare('SELECT code FROM vendors WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: `Vendor ${cleanCode} already exists.` });
    return;
  }

  db.prepare(
    `INSERT INTO vendors (code, name, company_code, purchasing_org_code, tax_id, gst_rate, payment_terms, currency, reconciliation_account, street, city, country)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    cleanCode,
    name.trim(),
    companyCode || '1000',
    purchasingOrgCode || '1000',
    taxId || `TAX-${cleanCode}`,
    typeof gstRate === 'number' ? gstRate : 10.0,
    paymentTerms || 'NET30',
    (currency || 'USD').toUpperCase(),
    reconciliationAccount || '210000',
    (street || '').trim(),
    city.trim(),
    country.trim().toUpperCase()
  );

  recordAuditLog({
    user: req.user,
    tcode: 'XK01',
    action: 'CREATE_VENDOR',
    entityType: 'VENDOR',
    entityId: cleanCode,
    details: { name },
  });
  res.status(201).json({ ok: true, code: cleanCode });
});

router.patch('/vendors/:code', requireRole('ADMIN', 'BUYER', 'FINANCE'), (req: AuthRequest, res) => {
  const vendorCode = req.params.code.toUpperCase();
  const existing = db.prepare('SELECT * FROM vendors WHERE code = ?').get(vendorCode) as Record<string, string | number | null> | undefined;
  if (!existing) {
    res.status(404).json({ error: `Vendor ${vendorCode} not found.` });
    return;
  }

  const { name, taxId, gstRate, paymentTerms, street, city, country, isBlocked } = req.body as {
    name?: string;
    taxId?: string;
    gstRate?: number;
    paymentTerms?: string;
    street?: string;
    city?: string;
    country?: string;
    isBlocked?: boolean;
  };

  db.prepare(
    `UPDATE vendors
     SET name = ?, tax_id = ?, gst_rate = ?, payment_terms = ?, street = ?, city = ?, country = ?, is_blocked = ?
     WHERE code = ?`
  ).run(
    name ?? existing.name,
    taxId ?? existing.tax_id,
    typeof gstRate === 'number' ? gstRate : existing.gst_rate,
    paymentTerms ?? existing.payment_terms,
    street ?? existing.street,
    city ?? existing.city,
    country ?? existing.country,
    typeof isBlocked === 'boolean' ? (isBlocked ? 1 : 0) : existing.is_blocked,
    vendorCode
  );

  recordAuditLog({
    user: req.user,
    tcode: typeof isBlocked === 'boolean' ? 'XK05' : 'XK02',
    action: typeof isBlocked === 'boolean' ? (isBlocked ? 'BLOCK_VENDOR' : 'UNBLOCK_VENDOR') : 'UPDATE_VENDOR',
    entityType: 'VENDOR',
    entityId: vendorCode,
  });

  res.json({ ok: true });
});

export default router;
