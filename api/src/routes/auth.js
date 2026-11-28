import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db/pool.js';
import {
  authLimiter,
  clearAuthCookies,
  requireAdmin,
  requireAuth,
  requireCsrf,
  setAuthCookies,
  signJwt,
  writeAuditLog,
} from '../middleware/security.js';

const router = Router();
const USERNAME_RE = /^[a-z0-9_]{3,32}$/;

router.get('/setup-status', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT COUNT(*)::int AS cnt FROM users');
    res.json({ ok: true, needsSetup: rows[0].cnt === 0 });
  } catch (err) {
    next(err);
  }
});

router.post('/setup', authLimiter, async (req, res, next) => {
  try {
    const { rows: countRows } = await query('SELECT COUNT(*)::int AS cnt FROM users');
    if (countRows[0].cnt > 0) {
      return res.status(409).json({ ok: false, error: 'ระบบได้ตั้งค่าผู้ดูแลเริ่มต้นแล้ว' });
    }
    const { username, email, password } = req.body || {};
    if (!USERNAME_RE.test(username || '') || !email || !password || password.length < 12) {
      return res.status(400).json({ ok: false, error: 'ข้อมูลไม่ถูกต้อง (รหัสผ่านต้องยาวอย่างน้อย 12 ตัวอักษร)' });
    }
    const hash = await bcrypt.hash(password, 12);
    const { rows } = await query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, 'superadmin')
       RETURNING id, username, email, role`,
      [username, email.trim().toLowerCase(), hash]
    );
    const user = rows[0];
    const token = signJwt(user);
    const csrfToken = setAuthCookies(res, token);
    req.user = user;
    await writeAuditLog(req, 'auth.setup', user.username, 'success');
    res.status(201).json({ ok: true, user, csrfToken });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ ok: false, error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
    }
    const { rows } = await query(
      'SELECT id, username, email, password_hash, role, is_active FROM users WHERE username = $1',
      [String(username).trim()]
    );
    const user = rows[0];
    if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
      await writeAuditLog(req, 'auth.login', String(username), 'failed');
      return res.status(401).json({ ok: false, error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }

    const safeUser = { id: user.id, username: user.username, email: user.email, role: user.role };
    const token = signJwt(safeUser);
    const csrfToken = setAuthCookies(res, token);
    req.user = safeUser;
    await writeAuditLog(req, 'auth.login', user.username, 'success');
    res.json({ ok: true, user: safeUser, csrfToken });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, requireCsrf, async (req, res) => {
  await writeAuditLog(req, 'auth.logout', req.user.username, 'success');
  clearAuthCookies(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ ok: true, user: req.user });
});

router.post('/change-password', requireAuth, requireCsrf, authLimiter, async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password || new_password.length < 12) {
      return res.status(400).json({ ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 12 ตัวอักษร' });
    }
    const { rows } = await query('SELECT id, username, password_hash FROM users WHERE id = $1', [req.user.id]);
    const u = rows[0];
    if (!u || !(await bcrypt.compare(current_password, u.password_hash))) {
      return res.status(401).json({ ok: false, error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
    }
    const hash = await bcrypt.hash(new_password, 12);
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    await writeAuditLog(req, 'auth.change_password', u.username, 'success');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/users', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const sql =
      req.user.role === 'superadmin'
        ? 'SELECT id, username, email, role, is_active, created_at FROM users ORDER BY id ASC'
        : "SELECT id, username, email, role, is_active, created_at FROM users WHERE role = 'tenant' ORDER BY id ASC";
    const { rows } = await query(sql);
    res.json({ ok: true, users: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/users', requireAuth, requireCsrf, requireAdmin, async (req, res, next) => {
  try {
    const { username, email, password, role = 'tenant' } = req.body || {};
    if (!USERNAME_RE.test(username || '') || !email || !password || password.length < 12) {
      return res.status(400).json({ ok: false, error: 'ข้อมูลผู้ใช้ไม่ถูกต้อง (รหัสผ่าน >= 12 ตัวอักษร)' });
    }
    if (!['superadmin', 'admin', 'tenant'].includes(role)) {
      return res.status(400).json({ ok: false, error: 'สิทธิ์ผู้ใช้ไม่ถูกต้อง' });
    }
    if (req.user.role === 'admin' && role !== 'tenant') {
      return res.status(403).json({ ok: false, error: 'Admin สามารถเพิ่มได้เฉพาะสมาชิก Tenant เท่านั้น' });
    }
    const hash = await bcrypt.hash(password, 12);
    const { rows } = await query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, username, email, role, is_active, created_at`,
      [username, email.trim().toLowerCase(), hash, role]
    );
    await writeAuditLog(req, 'users.create', username, 'success', { role });
    res.status(201).json({ ok: true, user: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ ok: false, error: 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่ในระบบแล้ว' });
    }
    next(err);
  }
});

router.delete('/users/:id', requireAuth, requireCsrf, requireAdmin, async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ ok: false, error: 'รหัสผู้ใช้ไม่ถูกต้อง' });
    }
    if (targetId === req.user.id) {
      return res.status(400).json({ ok: false, error: 'ไม่สามารถลบบัญชีของตัวเองได้' });
    }
    const { rows } = await query('SELECT id, username, role FROM users WHERE id = $1', [targetId]);
    const target = rows[0];
    if (!target) {
      return res.status(404).json({ ok: false, error: 'ไม่พบบัญชีผู้ใช้' });
    }
    if (req.user.role === 'admin' && target.role !== 'tenant') {
      return res.status(403).json({ ok: false, error: 'Admin สามารถลบได้เฉพาะสมาชิก Tenant เท่านั้น' });
    }
    await query('DELETE FROM users WHERE id = $1', [targetId]);
    await writeAuditLog(req, 'users.delete', target.username, 'success', { role: target.role });
    res.json({ ok: true });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({ ok: false, error: 'ไม่สามารถลบผู้ใช้ได้ เนื่องจากยังมี Host ที่ผูกอยู่กับบัญชีนี้' });
    }
    next(err);
  }
});

export default router;
