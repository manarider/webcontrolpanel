import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.js';
import hostRoutes from './routes/hosts.js';
import domainRoutes from './routes/domains.js';
import databaseRoutes from './routes/databases.js';
import systemRoutes from './routes/system.js';
import filesRoutes from './routes/files.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", 'https://static.cloudflareinsights.com'],
        'connect-src': ["'self'", 'https://cloudflareinsights.com'],
        'media-src': ["'self'", 'data:'],
      },
    },
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '256kb' }));

if (process.env.CORS_ORIGIN) {
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', process.env.CORS_ORIGIN);
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'webhost-panel-api' });
});

app.use('/api/auth', authRoutes);
app.use('/api/hosts', hostRoutes);
app.use('/api', domainRoutes);
app.use('/api/databases', databaseRoutes);
app.use('/api/system', systemRoutes);
app.use('/api/files', filesRoutes);

const webDistDir = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  const status = err.statusCode || 500;
  res.status(status).json({
    ok: false,
    error: err.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์',
  });
});

const port = Number(process.env.PORT || 3080);
const host = process.env.HOST || '127.0.0.1';

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, host, () => {
    console.log(`webhost-panel-api listening on http://${host}:${port}`);
  });
}

export default app;
