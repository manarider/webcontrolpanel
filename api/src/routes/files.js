import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { query } from '../db/pool.js';
import { callAgent } from '../services/agentClient.js';
import {
  isAdminOrSuper,
  mutationLimiter,
  requireAuth,
  requireCsrf,
  writeAuditLog,
} from '../middleware/security.js';

const router = Router();
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB (Cloudflare limit)
const TMP_UPLOAD_DIR = '/opt/webhost-panel/tmp_uploads';

fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true });

const upload = multer({
  dest: TMP_UPLOAD_DIR,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

async function verifyHostAccess(req, hostName) {
  const { rows } = await query('SELECT * FROM hosts WHERE host_name = $1', [hostName]);
  const host = rows[0];
  if (!host) return { error: 404, msg: 'ไม่พบ Host' };
  if (!isAdminOrSuper(req.user) && host.owner_id !== req.user.id) {
    return { error: 403, msg: 'ไม่มีสิทธิ์เข้าถึงไฟล์ของ Host นี้' };
  }
  return { host };
}

router.get('/list', requireAuth, async (req, res, next) => {
  try {
    const { host, root = 'public_html', path: relPath = '' } = req.query;
    const check = await verifyHostAccess(req, String(host || ''));
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    const data = await callAgent(
      'GET',
      `/files/list?host=${encodeURIComponent(host)}&root=${encodeURIComponent(root)}&path=${encodeURIComponent(relPath)}`
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/mkdir', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { host_name, root = 'public_html', path: relPath } = req.body || {};
    const check = await verifyHostAccess(req, host_name);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    await callAgent('POST', '/files/mkdir', { host_name, root, path: relPath });
    await writeAuditLog(req, 'files.mkdir', `${host_name}:${root}/${relPath}`, 'success');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/delete', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { host_name, root = 'public_html', path: relPath } = req.body || {};
    const check = await verifyHostAccess(req, host_name);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    await callAgent('POST', '/files/delete', { host_name, root, path: relPath });
    await writeAuditLog(req, 'files.delete', `${host_name}:${root}/${relPath}`, 'success');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/upload',
  requireAuth,
  requireCsrf,
  mutationLimiter,
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ ok: false, error: 'ไฟล์มีขนาดเกิน 100 MB (เกินขีดจำกัด Cloudflare)' });
        }
        return res.status(400).json({ ok: false, error: err.message });
      }
      next();
    });
  },
  async (req, res, next) => {
    const tempFile = req.file?.path;
    try {
      if (!req.file) {
        return res.status(400).json({ ok: false, error: 'ไม่พบไฟล์ที่อัปโหลด' });
      }
      const {
        host_name,
        root = 'public_html',
        dir_path = '',
        auto_unzip = 'false',
        clean_target = 'false',
      } = req.body || {};

      const check = await verifyHostAccess(req, host_name);
      if (check.error) {
        if (tempFile) fs.unlink(tempFile, () => {});
        return res.status(check.error).json({ ok: false, error: check.msg });
      }

      const saved = await callAgent(
        'POST',
        '/files/upload-save',
        {
          host_name,
          root,
          dir_path,
          file_name: path.basename(req.file.originalname),
          temp_path: tempFile,
        },
        120000
      );

      let extractedCount = null;
      if (auto_unzip === 'true') {
        const unzipRes = await callAgent(
          'POST',
          '/files/unzip',
          {
            host_name,
            root,
            dir_path,
            files: [saved.saved_path],
            clean_target: clean_target === 'true',
          },
          300000
        );
        extractedCount = unzipRes.extracted_count;
      }

      await writeAuditLog(req, 'files.upload', `${host_name}:${root}/${saved.saved_path}`, 'success', {
        size: req.file.size,
        auto_unzip: auto_unzip === 'true',
        extracted_count: extractedCount,
      });

      res.json({ ok: true, saved_path: saved.saved_path, extracted_count: extractedCount });
    } catch (err) {
      if (tempFile && fs.existsSync(tempFile)) {
        fs.unlink(tempFile, () => {});
      }
      next(err);
    }
  }
);

router.post('/unzip', requireAuth, requireCsrf, mutationLimiter, async (req, res, next) => {
  try {
    const { host_name, root = 'public_html', dir_path = '', files = [], clean_target = false } = req.body || {};
    const check = await verifyHostAccess(req, host_name);
    if (check.error) return res.status(check.error).json({ ok: false, error: check.msg });

    const out = await callAgent(
      'POST',
      '/files/unzip',
      { host_name, root, dir_path, files, clean_target: Boolean(clean_target) },
      300000
    );
    await writeAuditLog(req, 'files.unzip', `${host_name}:${root}/${dir_path}`, 'success', {
      files,
      extracted_count: out.extracted_count,
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

export default router;
