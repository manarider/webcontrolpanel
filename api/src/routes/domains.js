import net from 'node:net';
import { Router } from 'express';
import { query } from '../db/pool.js';
import { callAgent } from '../services/agentClient.js';
import { isAdminOrSuper, mutationLimiter, requireAdmin, requireAuth, requireCsrf, writeAuditLog } from '../middleware/security.js';

const router = Router();
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function isPortFreeOnOS(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true));
    });
  });
}

async function allocateFreePort() {
  const { rows } = await query('SELECT internal_port FROM domains WHERE internal_port IS NOT NULL');
  const used = new Set(rows.map((r) => r.internal_port));
  for (let p = 3100; p <= 3999; p++) {
    if (!used.has(p) && (await isPortFreeOnOS(p))) {
      return p;
    }
  }
  throw new Error('พอร์ตภายใน (3100-3999) เต็มหมดแล้ว');
}

function defaultStartCmd(hostName, runtimeType) {
  switch (runtimeType) {
    case 'node':
      return '/usr/bin/node server.js';
    case 'go':
      return `/srv/host/${hostName}/app/app-bin`;
    case 'python':
      return `/usr/bin/python3 app.py`;
    default:
      return '';
  }
}

function upsertEnvLine(existingEnv, key, value) {
  const lines = (existingEnv || '').split(/\r?\n/).filter((l, i, arr) => !(i === arr.length - 1 && l === ''));
  let found = false;
  const updated = lines.map((l) => {
    if (l.trim().startsWith(`${key}=`)) {
      found = true;
      return `${key}=${value}`;
    }
    return l;
  });
  if (!found) {
    updated.push(`${key}=${value}`);
  }
  return updated.join('\n') + '\n';
}

async function verifyHostOwnership(req, hostName) {
  const { rows } = await query('SELECT * FROM hosts WHERE host_name = $1', [hostName]);
  const host = rows[0];
  if (!host) return { error: 404, msg: 'ไม่พบ Host' };
  if (!isAdminOrSuper(req.user) && host.owner_id !== req.user.id) {
    return { error: 403, msg: 'ไม่มีสิทธิ์จัดการ Host นี้' };
  }
  return { host };
}

router.get('/domains', requireAuth, async (req, res, next) => {
  try {
    const sql = isAdminOrSuper(req.user)
      ? `SELECT d.*, h.host_name FROM domains d JOIN hosts h ON h.id = d.host_id ORDER BY d.id DESC`
      : `SELECT d.*, h.host_name FROM domains d JOIN hosts h ON h.id = d.host_id WHERE h.owner_id = $1 ORDER BY d.id DESC`;
    const params = isAdminOrSuper(req.user) ? [] : [req.user.id];
    const { rows } = await query(sql, params);
    res.json({ ok: true, domains: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/domains', requireAuth, requireCsrf, requireAdmin, mutationLimiter, async (req, res, next) => {
  try {
    const { host_name, domain_name, runtime_type } = req.body || {};
    const domain = String(domain_name || '').trim().toLowerCase();
    if (!DOMAIN_RE.test(domain) || !['php', 'node', 'go', 'python'].includes(runtime_type)) {
      return res.status(400).json({ ok: false, error: 'ชื่อโดเมนหรือประเภท Runtime ไม่ถูกต้อง' });
    }
    const check = await verifyHostOwnership(req, host_name);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    let port = null;
    if (runtime_type === 'php') {
      await callAgent('POST', '/domains/php', { host_name, domain_name: domain });
    } else {
      port = await allocateFreePort();
      await callAgent('POST', '/domains/proxy', { host_name, domain_name: domain, port });
    }

    // Auto-generate .start_cmd and .env for the selected runtime
    try {
      const cfg = await callAgent('GET', `/apps/config?host=${encodeURIComponent(host_name)}`).catch(() => ({
        start_cmd: '',
        env_content: '',
      }));
      let envContent = cfg.env_content || '';
      if (port) {
        envContent = upsertEnvLine(envContent, 'PORT', String(port));
        envContent = upsertEnvLine(envContent, 'HOST', '127.0.0.1');
      } else if (!envContent.trim()) {
        envContent = 'APP_ENV=production\n';
      }
      const startCmd = cfg.start_cmd?.trim() ? cfg.start_cmd.trim() : defaultStartCmd(host_name, runtime_type);
      await callAgent('POST', '/apps/config', {
        host_name,
        start_cmd: startCmd,
        env_content: envContent,
      });
      await callAgent('POST', '/apps/init-starter', {
        host_name,
        domain_name: domain,
        runtime_type,
        port: port || 0,
      }, 35000);
      if (runtime_type !== 'php') {
        await callAgent('POST', '/apps/service', { host_name, action: 'enable' });
        await callAgent('POST', '/apps/service', { host_name, action: 'restart' });
      }
    } catch {
      // Non-fatal if app config write fails
    }

    const { rows } = await query(
      `INSERT INTO domains (host_id, domain_name, runtime_type, internal_port)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [check.host.id, domain, runtime_type, port]
    );
    await writeAuditLog(req, 'domains.create', domain, 'success', { host_name, runtime_type, port });
    res.status(201).json({ ok: true, domain: { ...rows[0], host_name } });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ ok: false, error: 'โดเมนนี้ถูกผูกไว้ในระบบแล้ว' });
    }
    next(err);
  }
});

router.delete('/domains/:domainName', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const domain = req.params.domainName.toLowerCase();
    const { rows } = await query(
      'SELECT d.*, h.host_name, h.owner_id FROM domains d JOIN hosts h ON h.id = d.host_id WHERE d.domain_name = $1',
      [domain]
    );
    const row = rows[0];
    if (!row) return res.status(404).json({ ok: false, error: 'ไม่พบโดเมน' });
    if (!isAdminOrSuper(req.user) && row.owner_id !== req.user.id) {
      return res.status(403).json({ ok: false, error: 'ไม่มีสิทธิ์ลบโดเมนนี้' });
    }

    await callAgent('POST', '/domains/delete', { domain_name: domain });
    await query('DELETE FROM domains WHERE id = $1', [row.id]);
    await writeAuditLog(req, 'domains.delete', domain, 'success');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/apps/:hostName/config', requireAuth, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const check = await verifyHostOwnership(req, hostName);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    const out = await callAgent('GET', `/apps/config?host=${encodeURIComponent(hostName)}`);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

router.post('/apps/:hostName/config', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const check = await verifyHostOwnership(req, hostName);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    const { start_cmd = '', env_content = '' } = req.body || {};
    await callAgent('POST', '/apps/config', { host_name: hostName, start_cmd, env_content });
    await writeAuditLog(req, 'apps.config', hostName, 'success');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/apps/:hostName/service', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const check = await verifyHostOwnership(req, hostName);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    const { action } = req.body || {};
    const out = await callAgent('POST', '/apps/service', { host_name: hostName, action });
    if (action !== 'status') {
      await writeAuditLog(req, `apps.${action}`, hostName, 'success');
    }
    res.json(out);
  } catch (err) {
    next(err);
  }
});

router.get('/apps/:hostName/logs', requireAuth, async (req, res, next) => {
  try {
    const { hostName } = req.params;
    const check = await verifyHostOwnership(req, hostName);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    const lines = Math.min(500, Math.max(10, Number(req.query.lines || 100)));
    const out = await callAgent('GET', `/apps/logs?host=${encodeURIComponent(hostName)}&lines=${lines}`);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

export default router;
