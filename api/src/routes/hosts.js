import { Router } from 'express';
import { query } from '../db/pool.js';
import { callAgent } from '../services/agentClient.js';
import {
  isAdminOrSuper,
  mutationLimiter,
  requireAdmin,
  requireAuth,
  requireCsrf,
  writeAuditLog,
} from '../middleware/security.js';

const router = Router();
const HOST_RE = /^[a-z0-9]{3,20}$/;

function parseQuotaToMB(body) {
  if (body?.quota_mb !== undefined) {
    const mb = Number(body.quota_mb);
    return Number.isInteger(mb) && mb >= 10 && mb <= 3000000 ? mb : null;
  }
  const val = Number(body?.quota_value ?? body?.quota_gb);
  const unit = String(body?.quota_unit || 'GB').toUpperCase();
  if (!Number.isFinite(val) || val <= 0) return null;
  const mult = unit === 'MB' ? 1 : unit === 'TB' ? 1024 * 1024 : unit === 'GB' ? 1024 : 0;
  if (!mult) return null;
  const mb = Math.round(val * mult);
  return mb >= 10 && mb <= 3000000 ? mb : null;
}

async function findAccessibleHost(req, hostName) {
  const { rows } = await query(
    'SELECT h.*, u.username AS owner_username FROM hosts h JOIN users u ON u.id = h.owner_id WHERE h.host_name = $1',
    [hostName]
  );
  const host = rows[0];
  if (!host) return null;
  if (!isAdminOrSuper(req.user) && host.owner_id !== req.user.id) {
    return 'forbidden';
  }
  return host;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const sql = isAdminOrSuper(req.user)
      ? `SELECT h.id, h.host_name, h.owner_id, u.username AS owner_username, h.quota_gb, h.quota_mb, h.status, h.created_at
         FROM hosts h JOIN users u ON u.id = h.owner_id ORDER BY h.id DESC`
      : `SELECT h.id, h.host_name, h.owner_id, u.username AS owner_username, h.quota_gb, h.quota_mb, h.status, h.created_at
         FROM hosts h JOIN users u ON u.id = h.owner_id WHERE h.owner_id = $1 ORDER BY h.id DESC`;
    const params = isAdminOrSuper(req.user) ? [] : [req.user.id];
    const { rows } = await query(sql, params);

    let quotaMap = new Map();
    try {
      const qRes = await callAgent('GET', '/hosts/quotas');
      for (const q of qRes.quotas || []) {
        quotaMap.set(q.project, q);
      }
    } catch {
      // Agent might be offline in dev; return DB rows gracefully.
    }

    const hosts = rows.map((h) => {
      const q = quotaMap.get(h.host_name);
      const fallbackMB = Number(h.quota_mb || h.quota_gb * 1024);
      return {
        ...h,
        quota_mb: fallbackMB,
        used_mb: q ? Math.round(q.used_kb / 1024) : 0,
        hard_mb: q && q.hard_kb > 0 ? Math.round(q.hard_kb / 1024) : fallbackMB,
      };
    });
    res.json({ ok: true, hosts });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  const { host_name, password, owner_id } = req.body || {};
  if (!HOST_RE.test(host_name || '')) {
    return res.status(400).json({ ok: false, error: 'host_name ต้องเป็นตัวอักษรพิมพ์เล็กหรือตัวเลข 3-20 ตัว' });
  }
  const quotaMB = parseQuotaToMB(req.body);
  if (!quotaMB) {
    return res.status(400).json({ ok: false, error: 'ขนาดพื้นที่ต้องอยู่ระหว่าง 10 MB ถึง 3,000,000 MB' });
  }
  const quotaGB = Math.max(1, Math.round(quotaMB / 1024));
  if (!password || password.length < 12) {
    return res.status(400).json({ ok: false, error: 'รหัสผ่าน SFTP ต้องยาวอย่างน้อย 12 ตัวอักษร' });
  }
  const ownerId = owner_id ? Number(owner_id) : req.user.id;

  try {
    const { rows } = await query(
      `INSERT INTO hosts (host_name, owner_id, quota_gb, quota_mb, status)
       VALUES ($1, $2, $3, $4, 'pending') RETURNING *`,
      [host_name, ownerId, quotaGB, quotaMB]
    );
    const host = rows[0];

    try {
      await callAgent('POST', '/hosts/create', { host_name, quota_mb: quotaMB, password }, 35000);
      await query("UPDATE hosts SET status = 'active' WHERE id = $1", [host.id]);
      await writeAuditLog(req, 'hosts.create', host_name, 'success', { quota_mb: quotaMB });
      res.status(201).json({ ok: true, host: { ...host, status: 'active' } });
    } catch (agentErr) {
      await query('DELETE FROM hosts WHERE id = $1', [host.id]);
      await writeAuditLog(req, 'hosts.create', host_name, 'failed', { error: agentErr.message });
      res.status(502).json({ ok: false, error: agentErr.message });
    }
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ ok: false, error: 'ชื่อ Host นี้มีอยู่ในระบบแล้ว' });
    }
    next(err);
  }
});

router.patch('/:hostName/quota', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const quotaMB = parseQuotaToMB(req.body);
    if (!HOST_RE.test(hostName) || !quotaMB) {
      return res.status(400).json({ ok: false, error: 'พารามิเตอร์ขนาดพื้นที่ไม่ถูกต้อง (10 MB - 3,000,000 MB)' });
    }
    const quotaGB = Math.max(1, Math.round(quotaMB / 1024));
    await callAgent('POST', '/hosts/quota', { host_name: hostName, quota_mb: quotaMB });
    const { rows } = await query(
      'UPDATE hosts SET quota_gb = $1, quota_mb = $2 WHERE host_name = $3 RETURNING *',
      [quotaGB, quotaMB, hostName]
    );
    await writeAuditLog(req, 'hosts.quota', hostName, 'success', { quota_mb: quotaMB });
    res.json({ ok: true, host: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch('/:hostName/owner', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const ownerId = Number(req.body?.owner_id);
    if (!HOST_RE.test(hostName) || !Number.isInteger(ownerId) || ownerId <= 0) {
      return res.status(400).json({ ok: false, error: 'พารามิเตอร์ไม่ถูกต้อง' });
    }
    const { rows: userRows } = await query('SELECT id, username FROM users WHERE id = $1', [ownerId]);
    if (!userRows[0]) {
      return res.status(404).json({ ok: false, error: 'ไม่พบผู้ใช้ที่ระบุ' });
    }
    const { rows } = await query(
      'UPDATE hosts SET owner_id = $1 WHERE host_name = $2 RETURNING *',
      [ownerId, hostName]
    );
    if (!rows[0]) {
      return res.status(404).json({ ok: false, error: 'ไม่พบ Host' });
    }
    await writeAuditLog(req, 'hosts.owner', hostName, 'success', { owner: userRows[0].username });
    res.json({ ok: true, host: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:hostName/password', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const host = await findAccessibleHost(req, hostName);
    if (!host) return res.status(404).json({ ok: false, error: 'ไม่พบ Host' });
    if (host === 'forbidden') return res.status(403).json({ ok: false, error: 'ไม่มีสิทธิ์เข้าถึง Host นี้' });

    const { password } = req.body || {};
    if (!password || password.length < 12) {
      return res.status(400).json({ ok: false, error: 'รหัสผ่านต้องยาวอย่างน้อย 12 ตัวอักษร' });
    }
    await callAgent('POST', '/hosts/password', { host_name: hostName, password });
    await writeAuditLog(req, 'hosts.password', hostName, 'success');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/:hostName', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    if (!HOST_RE.test(hostName)) {
      return res.status(400).json({ ok: false, error: 'ชื่อ Host ไม่ถูกต้อง' });
    }
    await callAgent('POST', '/hosts/delete', { host_name: hostName }, 35000);
    await query('DELETE FROM hosts WHERE host_name = $1', [hostName]);
    await writeAuditLog(req, 'hosts.delete', hostName, 'success');
    res.json({ ok: true });
  } catch (err) {
    await writeAuditLog(req, 'hosts.delete', req.params.hostName, 'failed', { error: err.message });
    next(err);
  }
});

export default router;
