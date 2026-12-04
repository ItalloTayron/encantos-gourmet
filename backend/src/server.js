const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const db = require('./config/database');
const { dispatchApiRoute } = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;
const frontendDir = path.join(__dirname, '..', '..', 'frontend');
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const SLOW_REQUEST_THRESHOLD_MS = Number(process.env.SLOW_REQUEST_MS) || 500;

// Cache em memória de arquivos estáticos com pré-compressão Brotli + Gzip + ETag
const staticAssetCache = new Map();

const STATIC_MIME_TYPES = {
  '.html': { contentType: 'text/html; charset=utf-8', compressible: true },
  '.css': { contentType: 'text/css; charset=utf-8', compressible: true },
  '.js': { contentType: 'application/javascript; charset=utf-8', compressible: true },
  '.png': { contentType: 'image/png', compressible: false },
  '.webp': { contentType: 'image/webp', compressible: false },
  '.ico': { contentType: 'image/png', compressible: false },
  '.woff2': { contentType: 'font/woff2', compressible: false }
};

function computeEtag(buf) {
  const hash = crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 20);
  return `"${buf.length.toString(16)}-${hash}"`;
}

function getStaticAsset(filePath, compressible) {
  const stat = fs.statSync(filePath);
  const cached = staticAssetCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached;
  }
  const raw = fs.readFileSync(filePath);
  const etag = computeEtag(raw);
  const entry = {
    raw,
    etag,
    mtimeMs: stat.mtimeMs,
    gzip: compressible ? zlib.gzipSync(raw) : null,
    br: compressible
      ? zlib.brotliCompressSync(raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }
        })
      : null
  };
  staticAssetCache.set(filePath, entry);
  return entry;
}

function createResAdapter(req, res, startHr) {
  let customCacheControl = false;
  const origSetHeader = res.setHeader.bind(res);
  const origEnd = res.end.bind(res);

  res.setHeader = (name, value) => {
    if (String(name).toLowerCase() === 'cache-control') {
      customCacheControl = true;
    }
    return origSetHeader(name, value);
  };

  res.end = (...args) => {
    if (!res.headersSent) {
      const durMs = Number(process.hrtime.bigint() - startHr) / 1e6;
      origSetHeader('Server-Timing', `app;dur=${durMs.toFixed(2)}`);
      if (durMs >= SLOW_REQUEST_THRESHOLD_MS) {
        console.warn(
          `[SLOW_REQUEST] ${req.method} ${req.url} -> HTTP ${res.statusCode} em ${durMs.toFixed(1)}ms`
        );
      }
    }
    return origEnd(...args);
  };

  res.statusCode = 200;
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };

  res.json = (data) => {
    const rawBuf = Buffer.from(JSON.stringify(data), 'utf8');
    origSetHeader('Content-Type', 'application/json; charset=utf-8');
    if (!customCacheControl) {
      origSetHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else if (req.method === 'GET' && res.statusCode === 200) {
      const etag = computeEtag(rawBuf);
      origSetHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) {
        res.statusCode = 304;
        return res.end();
      }
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (rawBuf.length >= 512 && /\b(br|gzip)\b/i.test(acceptEncoding)) {
      origSetHeader('Vary', 'Accept-Encoding');
      if (/\bbr\b/i.test(acceptEncoding)) {
        const brBuf = zlib.brotliCompressSync(rawBuf, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
        });
        origSetHeader('Content-Encoding', 'br');
        origSetHeader('Content-Length', brBuf.length);
        return res.end(brBuf);
      }
      if (/\bgzip\b/i.test(acceptEncoding)) {
        const gzBuf = zlib.gzipSync(rawBuf);
        origSetHeader('Content-Encoding', 'gzip');
        origSetHeader('Content-Length', gzBuf.length);
        return res.end(gzBuf);
      }
    }

    origSetHeader('Content-Length', rawBuf.length);
    return res.end(rawBuf);
  };

  return res;
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        return reject(new Error('PAYLOAD_TOO_LARGE'));
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function resolveFrontendStaticFile(pathname) {
  const normalized = pathname.replace(/^\/frontend\//, '/');
  const allowedFiles = {
    '/logo.webp': 'logo.webp',
    '/logo.png': 'logo.png',
    '/favicon.png': 'favicon.png',
    '/favicon.ico': 'favicon.png',
    '/styles.css': 'styles.css',
    '/admin.js': 'admin.js'
  };
  if (allowedFiles[normalized]) {
    return path.join(frontendDir, allowedFiles[normalized]);
  }
  return null;
}

function sendStaticAsset(req, res, filePath, { isHtmlShell = false } = {}) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = STATIC_MIME_TYPES[ext] || { contentType: 'application/octet-stream', compressible: false };
  const asset = getStaticAsset(filePath, mime.compressible);

  res.setHeader('Content-Type', mime.contentType);
  res.setHeader('ETag', asset.etag);

  if (isHtmlShell) {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  } else if (req.query && req.query.v) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
  }

  if (req.headers['if-none-match'] === asset.etag) {
    res.statusCode = 304;
    return res.end();
  }

  if (mime.compressible) {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    res.setHeader('Vary', 'Accept-Encoding');
    if (/\bbr\b/i.test(acceptEncoding) && asset.br) {
      res.setHeader('Content-Encoding', 'br');
      res.setHeader('Content-Length', asset.br.length);
      return res.end(asset.br);
    }
    if (/\bgzip\b/i.test(acceptEncoding) && asset.gzip) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', asset.gzip.length);
      return res.end(asset.gzip);
    }
  }

  res.setHeader('Content-Length', asset.raw.length);
  return res.end(asset.raw);
}

function resolveAllowedCorsOrigin(req) {
  const origin = req.headers['origin'];
  const envOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!origin) {
    return envOrigins.length > 0 ? envOrigins[0] : '*';
  }

  const defaultAllowed = [
    'https://encantos-gourmet-frontend.vercel.app',
    'https://encantos-gourmet-api.onrender.com'
  ];
  const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  const allowedSet = new Set([...defaultAllowed, ...envOrigins]);

  if (isLocalOrigin || allowedSet.has(origin) || /\.vercel\.app$/i.test(origin)) {
    return origin;
  }
  return envOrigins[0] || 'https://encantos-gourmet-frontend.vercel.app';
}

async function handleRequest(req, rawRes) {
  const startHr = process.hrtime.bigint();
  const res = createResAdapter(req, rawRes, startHr);

  // Cabeçalhos de Segurança HTTP (anti-Clickjacking, anti-MIME sniffing e CSP)
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://encantos-gourmet-api.onrender.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://encantos-gourmet-api.onrender.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com data:; img-src 'self' https: http: data: blob:; connect-src 'self' https://encantos-gourmet-api.onrender.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
  );

  // CORS Headers com validação de origem
  const allowedOrigin = resolveAllowedCorsOrigin(req);
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  if (allowedOrigin !== '*') {
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match');
  res.setHeader('Access-Control-Expose-Headers', 'Server-Timing, ETag, X-Limit, X-Offset, X-Has-More');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const parsedUrl = new URL(req.url || '/', 'https://encantos-gourmet-api.onrender.com');
  const pathname = parsedUrl.pathname || '/';
  req.query = Object.fromEntries(parsedUrl.searchParams.entries());
  req.params = {};

  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    try {
      req.body = await parseJsonBody(req);
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        return res.status(413).json({ error: 'Payload excede o limite máximo permitido (2 MB).' });
      }
      req.body = {};
    }
  } else {
    req.body = {};
  }

  // Despacha rotas da API REST (/api/* e /health)
  if (await dispatchApiRoute(req, res, pathname)) {
    return;
  }

  // Servir arquivos estáticos do frontend (imagens WebP/PNG, CSS compilado, chunk admin.js)
  if (req.method === 'GET') {
    const staticFilePath = resolveFrontendStaticFile(pathname);
    if (staticFilePath && fs.existsSync(staticFilePath)) {
      return sendStaticAsset(req, res, staticFilePath, { isHtmlShell: false });
    }
  }

  // Servir Frontend estático (index.html) com cache em memória, ETag e compressão Brotli/Gzip
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return sendStaticAsset(req, res, indexPath, { isHtmlShell: true });
  }

  res.status(404).json({ error: 'Rota não encontrada.' });
}

async function startServer() {
  await db.initDatabase();

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error('Erro inesperado:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Erro interno no servidor.' }));
    });
  });

  server.listen(PORT, () => {
    console.log('==================================================================');
    console.log('🍰 Encantos Gourmet — Cardápio Digital & Admin CMS');
    console.log('📍 São Luís de Montes Belos - GO (Rua Jabaquara 530, Centro)');
    console.log(`🗄️  Modo de Persistência: ${db.getStorageMode()}`);
    console.log(`🚀 Servidor rodando na porta ${PORT} (https://encantos-gourmet-api.onrender.com)`);
    console.log(`🔐 Login do Lojista configurado para o usuário: "${process.env.ADMIN_USER || 'admin'}"`);
    console.log('==================================================================');
  });
}

startServer();
