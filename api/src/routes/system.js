import { Router } from 'express';
import { query } from '../db/pool.js';
import { callAgent } from '../services/agentClient.js';
import {
  mutationLimiter,
  requireAdmin,
  requireAuth,
  requireCsrf,
  requireSuperadmin,
  writeAuditLog,
} from '../middleware/security.js';

const router = Router();

router.get('/telemetry', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const data = await callAgent('GET', '/telemetry');
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/tenant-summary', requireAuth, async (req, res, next) => {
  try {
    const { rows: hostRows } = await query(
      'SELECT id, host_name, quota_gb, quota_mb, status FROM hosts WHERE owner_id = $1 ORDER BY id DESC',
      [req.user.id]
    );
    const { rows: dbRows } = await query(
      `SELECT d.id, d.db_type, d.db_name, d.db_user, h.host_name
       FROM databases d JOIN hosts h ON h.id = d.host_id
       WHERE h.owner_id = $1 ORDER BY d.id DESC`,
      [req.user.id]
    );

    let quotaMap = new Map();
    try {
      const qRes = await callAgent('GET', '/hosts/quotas');
      for (const q of qRes.quotas || []) {
        quotaMap.set(q.project, q);
      }
    } catch {
      // ignore if agent unavailable
    }

    const hosts = hostRows.map((h) => {
      const q = quotaMap.get(h.host_name);
      const totalMB = q && q.hard_kb > 0 ? Math.round(q.hard_kb / 1024) : Number(h.quota_mb || h.quota_gb * 1024);
      const usedMB = q ? Math.round(q.used_kb / 1024) : 0;
      return {
        ...h,
        total_mb: totalMB,
        used_mb: usedMB,
        free_mb: Math.max(0, totalMB - usedMB),
      };
    });

    let sizeMap = {};
    if (dbRows.length > 0) {
      const pg = dbRows.filter((d) => d.db_type === 'pg').map((d) => d.db_name);
      const mongo = dbRows.filter((d) => d.db_type === 'mongo').map((d) => d.db_name);
      try {
        const sRes = await callAgent('POST', '/databases/sizes', { pg, mongo });
        sizeMap = sRes.sizes || {};
      } catch {
        // ignore
      }
    }

    const databases = dbRows.map((d) => ({
      ...d,
      size_bytes: sizeMap[`${d.db_type}:${d.db_name}`] || 0,
    }));

    res.json({ ok: true, hosts, databases });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', requireAuth, requireSuperadmin, async (_req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, actor_username, ip_address, action, target, status, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 100'
    );
    res.json({ ok: true, logs: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/backups/snapshots', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const data = await callAgent('GET', '/backups/snapshots');
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/backups/run', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  try {
    const data = await callAgent('POST', '/backups/run', {}, 15 * 60 * 1000);
    await writeAuditLog(req, 'backups.run', 'restic-repo', 'success');
    res.json(data);
  } catch (err) {
    await writeAuditLog(req, 'backups.run', 'restic-repo', 'failed', { error: err.message });
    next(err);
  }
});

router.post('/backups/restore', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  try {
    const { snapshot_id, include_path, target_dir } = req.body || {};
    const data = await callAgent(
      'POST',
      '/backups/restore',
      { snapshot_id, include_path, target_dir },
      10 * 60 * 1000
    );
    await writeAuditLog(req, 'backups.restore', include_path || snapshot_id, 'success', {
      snapshot_id,
      target_dir,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
