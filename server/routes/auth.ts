import { Router } from 'express';
import { db } from '../db.ts';
import {
  type AuthRequest,
  type AuthUser,
  type ErpRole,
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
  requireRole,
  recordAuditLog,
} from '../auth.ts';

const router = Router();
const VALID_ROLES: ErpRole[] = ['ADMIN', 'BUYER', 'APPROVER', 'WAREHOUSE', 'AP_CLERK', 'FINANCE'];

router.post('/auto-admin', (_req, res) => {
  let adminRow = db
    .prepare(
      "SELECT id, username, full_name, email, role, is_active FROM users WHERE role = 'ADMIN' AND is_active = 1 ORDER BY id ASC LIMIT 1"
    )
    .get() as (AuthUser & { is_active: number }) | undefined;

  if (!adminRow) {
    const existingAdmin = db
      .prepare('SELECT id, username, full_name, email, role, is_active FROM users WHERE username = ?')
      .get('admin') as (AuthUser & { is_active: number }) | undefined;

    if (existingAdmin) {
      db.prepare("UPDATE users SET role = 'ADMIN', is_active = 1 WHERE id = ?").run(existingAdmin.id);
      adminRow = {
        ...existingAdmin,
        role: 'ADMIN',
        is_active: 1,
      };
    } else {
      const info = db
        .prepare(
          `INSERT INTO users (username, full_name, email, password_hash, role, is_active)
           VALUES ('admin', 'ERP System Administrator', 'admin@meridian-erp.local', 'DIRECT_ADMIN_ACCESS', 'ADMIN', 1)`
        )
        .run();
      adminRow = {
        id: Number(info.lastInsertRowid),
        username: 'admin',
        full_name: 'ERP System Administrator',
        email: 'admin@meridian-erp.local',
        role: 'ADMIN',
        is_active: 1,
      };
    }
  }

  const user: AuthUser = {
    id: adminRow.id,
    username: adminRow.username,
    full_name: adminRow.full_name,
    email: adminRow.email,
    role: adminRow.role,
  };

  const token = signToken(user);
  res.json({ token, user });
});

router.get('/status', (_req, res) => {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  res.json({
    needsAdminClaim: countRow.cnt === 0 && !hasEnvPasscode,
    hasEnvPasscode,
    userCount: countRow.cnt,
  });
});

router.post('/claim-admin', (req, res) => {
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  if (hasEnvPasscode) {
    res.status(403).json({ error: 'Admin passcode is configured via environment secret. Use standard login.' });
    return;
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (countRow.cnt > 0) {
    res.status(409).json({ error: 'System administrator has already been claimed. Please sign in.' });
    return;
  }

  const { username, fullName, email, password } = req.body as {
    username?: string;
    fullName?: string;
    email?: string;
    password?: string;
  };

  if (!username || username.trim().length < 3 || !password || password.length < 6) {
    res.status(400).json({ error: 'Username (min 3 chars) and password (min 6 chars) are required.' });
    return;
  }

  const cleanUser = username.trim().toLowerCase();
  const cleanName = (fullName || 'ERP System Administrator').trim();
  const cleanEmail = (email || `${cleanUser}@meridian-erp.local`).trim();
  const passwordHash = hashPassword(password);

  const info = db
    .prepare(
      `INSERT INTO users (username, full_name, email, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, 'ADMIN', 1)`
    )
    .run(cleanUser, cleanName, cleanEmail, passwordHash);

  const user = {
    id: Number(info.lastInsertRowid),
    username: cleanUser,
    full_name: cleanName,
    email: cleanEmail,
    role: 'ADMIN' as ErpRole,
  };

  recordAuditLog({
    user,
    tcode: 'SU01',
    action: 'CLAIM_ADMIN',
    entityType: 'USER',
    entityId: user.id,
    details: { role: 'ADMIN' },
  });

  const token = signToken(user);
  res.status(201).json({ token, user });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const cleanUsername = username.trim().toLowerCase();
  const envPass = process.env.ADMIN_PASSCODE;

  // Support env ADMIN_PASSCODE override if configured
  if (envPass && envPass.length > 0 && cleanUsername === 'admin' && password === envPass) {
    let adminRow = db
      .prepare('SELECT id, username, full_name, email, role, is_active FROM users WHERE username = ?')
      .get('admin') as { id: number; username: string; full_name: string; email: string; role: ErpRole; is_active: number } | undefined;

    if (!adminRow) {
      const info = db
        .prepare(
          `INSERT INTO users (username, full_name, email, password_hash, role, is_active)
           VALUES ('admin', 'ERP Administrator', 'admin@meridian-erp.local', ?, 'ADMIN', 1)`
        )
        .run(hashPassword(envPass));
      adminRow = {
        id: Number(info.lastInsertRowid),
        username: 'admin',
        full_name: 'ERP Administrator',
        email: 'admin@meridian-erp.local',
        role: 'ADMIN',
        is_active: 1,
      };
    }
    const token = signToken(adminRow);
    res.json({ token, user: adminRow });
    return;
  }

  const userRow = db
    .prepare('SELECT id, username, full_name, email, password_hash, role, is_active FROM users WHERE username = ?')
    .get(cleanUsername) as
    | { id: number; username: string; full_name: string; email: string; password_hash: string; role: ErpRole; is_active: number }
    | undefined;

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials. Verify username and password.' });
    return;
  }

  if (userRow.is_active !== 1) {
    res.status(403).json({ error: 'User account is locked/inactive (SU01).' });
    return;
  }

  const user = {
    id: userRow.id,
    username: userRow.username,
    full_name: userRow.full_name,
    email: userRow.email,
    role: userRow.role,
  };

  recordAuditLog({
    user,
    tcode: 'LOGIN',
    action: 'SIGN_IN',
    entityType: 'USER',
    entityId: user.id,
  });

  const token = signToken(user);
  res.json({ token, user });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

router.get('/users', requireAuth, requireRole('ADMIN'), (_req, res) => {
  const rows = db
    .prepare('SELECT id, username, full_name, email, role, is_active, created_at FROM users ORDER BY id ASC')
    .all();
  res.json(rows);
});

router.post('/users', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const { username, fullName, email, password, role } = req.body as {
    username?: string;
    fullName?: string;
    email?: string;
    password?: string;
    role?: ErpRole;
  };

  if (!username || username.trim().length < 3 || !password || password.length < 6 || !role || !VALID_ROLES.includes(role)) {
    res.status(400).json({ error: 'Valid username (min 3 chars), password (min 6 chars), and ERP role are required.' });
    return;
  }

  const cleanUser = username.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
  if (existing) {
    res.status(409).json({ error: `User ${cleanUser} already exists.` });
    return;
  }

  const info = db
    .prepare(
      'INSERT INTO users (username, full_name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    )
    .run(
      cleanUser,
      (fullName || cleanUser).trim(),
      (email || `${cleanUser}@meridian-erp.local`).trim(),
      hashPassword(password),
      role
    );

  recordAuditLog({
    user: req.user,
    tcode: 'SU01',
    action: 'CREATE_USER',
    entityType: 'USER',
    entityId: Number(info.lastInsertRowid),
    details: { username: cleanUser, role },
  });

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    username: cleanUser,
    full_name: (fullName || cleanUser).trim(),
    email: (email || `${cleanUser}@meridian-erp.local`).trim(),
    role,
    is_active: 1,
  });
});

router.patch('/users/:id', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  const { role, isActive, fullName, password } = req.body as {
    role?: ErpRole;
    isActive?: boolean;
    fullName?: string;
    password?: string;
  };

  const target = db.prepare('SELECT id, username, role, is_active, full_name FROM users WHERE id = ?').get(userId) as
    | { id: number; username: string; role: ErpRole; is_active: number; full_name: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const nextRole = role && VALID_ROLES.includes(role) ? role : target.role;
  const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : target.is_active;
  const nextName = fullName ? fullName.trim() : target.full_name;

  if (password && password.length >= 6) {
    db.prepare('UPDATE users SET role = ?, is_active = ?, full_name = ?, password_hash = ? WHERE id = ?').run(
      nextRole,
      nextActive,
      nextName,
      hashPassword(password),
      userId
    );
  } else {
    db.prepare('UPDATE users SET role = ?, is_active = ?, full_name = ? WHERE id = ?').run(
      nextRole,
      nextActive,
      nextName,
      userId
    );
  }

  recordAuditLog({
    user: req.user,
    tcode: 'SU01',
    action: 'UPDATE_USER',
    entityType: 'USER',
    entityId: userId,
    details: { role: nextRole, isActive: nextActive === 1 },
  });

  res.json({ ok: true });
});

router.post('/impersonate/:id', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const targetId = Number(req.params.id);
  const target = db
    .prepare('SELECT id, username, full_name, email, role, is_active FROM users WHERE id = ?')
    .get(targetId) as (AuthUser & { is_active: number }) | undefined;

  if (!target || target.is_active !== 1) {
    res.status(404).json({ error: 'Active target user not found.' });
    return;
  }

  const user: AuthUser = {
    id: target.id,
    username: target.username,
    full_name: target.full_name,
    email: target.email,
    role: target.role,
  };

  recordAuditLog({
    user: req.user,
    tcode: 'SU01',
    action: 'SWITCH_USER_SESSION',
    entityType: 'USER',
    entityId: user.id,
    details: { targetUsername: user.username, targetRole: user.role },
  });

  const token = signToken(user);
  res.json({ token, user });
});

export default router;
