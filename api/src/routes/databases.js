import crypto from 'node:crypto';
import { Router } from 'express';
import { query } from '../db/pool.js';
import { callAgent } from '../services/agentClient.js';
import { isAdminOrSuper, mutationLimiter, requireAuth, requireCsrf, writeAuditLog } from '../middleware/security.js';

const router = Router();
const DB_IDENT_RE = /^[a-z0-9_]{3,32}$/;

function generateSafePassword(len = 20) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#^*_-';
  const bytes = crypto.randomBytes(len);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const sql = isAdminOrSuper(req.user)
      ? `SELECT d.*, h.host_name FROM databases d JOIN hosts h ON h.id = d.host_id ORDER BY d.id DESC`
      : `SELECT d.*, h.host_name FROM databases d JOIN hosts h ON h.id = d.host_id WHERE h.owner_id = $1 ORDER BY d.id DESC`;
    const params = isAdminOrSuper(req.user) ? [] : [req.user.id];
    const { rows } = await query(sql, params);
    res.json({ ok: true, databases: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { host_name, db_type, db_name } = req.body || {};
    if (!['pg', 'mongo'].includes(db_type) || !DB_IDENT_RE.test(db_name || '')) {
      return res.status(400).json({ ok: false, error: 'ประเภทหรือชื่อฐานข้อมูลไม่ถูกต้อง (a-z, 0-9, _ ความยาว 3-32)' });
    }
    const { rows: hostRows } = await query('SELECT * FROM hosts WHERE host_name = $1', [host_name]);
    const host = hostRows[0];
    if (!host) return res.status(404).json({ ok: false, error: 'ไม่พบ Host' });
    if (!isAdminOrSuper(req.user) && host.owner_id !== req.user.id) {
      return res.status(403).json({ ok: false, error: 'ไม่มีสิทธิ์สร้างฐานข้อมูลบน Host นี้' });
    }

    const db_user = `${db_name}_u`.slice(0, 32);
    const db_pass = generateSafePassword(20);

    await callAgent('POST', '/databases/create', { type: db_type, db_name, db_user, db_pass });
    const { rows } = await query(
      `INSERT INTO databases (host_id, db_type, db_name, db_user)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [host.id, db_type, db_name, db_user]
    );

    const connectionUri =
      db_type === 'pg'
        ? `postgresql://${db_user}:${db_pass}@127.0.0.1:5432/${db_name}`
        : `mongodb://${db_user}:${db_pass}@127.0.0.1:27017/${db_name}?authSource=${db_name}`;

    // Append connection string to /srv/host/<host>/app/.env automatically
    let envKey = db_type === 'pg' ? 'DATABASE_URL' : 'MONGO_URI';
    let envAdded = false;
    try {
      const cfg = await callAgent('GET', `/apps/config?host=${encodeURIComponent(host_name)}`);
      const existingEnv = cfg.env_content || '';
      const lines = existingEnv.split(/\r?\n/);
      if (lines.some((l) => l.trim().startsWith(`${envKey}=`))) {
        envKey = `${envKey}_${db_name.toUpperCase()}`;
      }
      const prefix = existingEnv && !existingEnv.endsWith('\n') ? '\n' : '';
      const updatedEnv = `${existingEnv}${prefix}${envKey}=${connectionUri}\n`;
      await callAgent('POST', '/apps/config', { host_name, env_content: updatedEnv });
      envAdded = true;
    } catch {
      // Non-fatal if .env update fails
    }

    await writeAuditLog(req, 'databases.create', db_name, 'success', { db_type, host_name, env_key: envAdded ? envKey : null });
    res.status(201).json({
      ok: true,
      database: { ...rows[0], host_name },
      connection_uri: connectionUri,
      env_key: envAdded ? envKey : null,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ ok: false, error: 'ชื่อฐานข้อมูลนี้มีอยู่ในระบบแล้ว' });
    }
    next(err);
  }
});

router.delete('/:dbName', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { dbName } = req.params;
    const { rows } = await query(
      'SELECT d.*, h.owner_id FROM databases d JOIN hosts h ON h.id = d.host_id WHERE d.db_name = $1',
      [dbName]
    );
    const dbRow = rows[0];
    if (!dbRow) return res.status(404).json({ ok: false, error: 'ไม่พบฐานข้อมูล' });
    if (!isAdminOrSuper(req.user) && dbRow.owner_id !== req.user.id) {
      return res.status(403).json({ ok: false, error: 'ไม่มีสิทธิ์ลบฐานข้อมูลนี้' });
    }

    await callAgent('POST', '/databases/delete', {
      type: dbRow.db_type,
      db_name: dbRow.db_name,
      db_user: dbRow.db_user,
    });
    await query('DELETE FROM databases WHERE id = $1', [dbRow.id]);
    await writeAuditLog(req, 'databases.delete', dbName, 'success', { db_type: dbRow.db_type });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
