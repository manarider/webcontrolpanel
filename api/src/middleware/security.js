import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { query } from '../db/pool.js';

export const AUTH_COOKIE = 'whp_token';
export const CSRF_COOKIE = 'whp_csrf';

export function getClientIP(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim().slice(0, 64);
  }
  return (req.ip || 'unknown').slice(0, 64);
}

export function signJwt(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '8h' }
  );
}

export function setAuthCookies(res, token) {
  const secure = process.env.COOKIE_SECURE === 'true';
  const csrfToken = crypto.randomBytes(24).toString('hex');

  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });

  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure,
    sameSite: 'strict',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });

  return csrfToken;
}

export function clearAuthCookies(res) {
  res.clearCookie(AUTH_COOKIE, { path: '/' });
  res.clearCookie(CSRF_COOKIE, { path: '/' });
}

export function requireAuth(req, res, next) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) {
    return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบ' });
  }
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ ok: false, error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
}

export function requireCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.headers['x-csrf-token'];
  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    return res.status(403).json({ ok: false, error: 'CSRF token ไม่ถูกต้อง' });
  }
  next();
}

export function isAdminOrSuper(user) {
  return user?.role === 'superadmin' || user?.role === 'admin';
}

export function requireAdmin(req, res, next) {
  if (!isAdminOrSuper(req.user)) {
    return res.status(403).json({ ok: false, error: 'ต้องใช้สิทธิ์ผู้ดูแลระบบ (admin หรือ superadmin)' });
  }
  next();
}

export function requireSuperadmin(req, res, next) {
  if (req.user?.role !== 'superadmin') {
    return res.status(403).json({ ok: false, error: 'ต้องใช้สิทธิ์ผู้ดูแลระบบสูงสุด (superadmin)' });
  }
  next();
}

export async function writeAuditLog(req, action, target, status, details = {}) {
  try {
    await query(
      `INSERT INTO audit_logs (actor_id, actor_username, ip_address, action, target, status, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        req.user?.id || null,
        req.user?.username || 'anonymous',
        getClientIP(req),
        action,
        target,
        status,
        JSON.stringify(details),
      ]
    );
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'มีการพยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่' },
});

export const mutationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'ส่งคำขอบ่อยเกินไป กรุณารอสักครู่' },
});
