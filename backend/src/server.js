const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const db = require('./config/database');
const { dispatchApiRoute } = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;
const frontendDir = path.join(__dirname, '..', '..', 'frontend');
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

let cachedIndexHtml = null;
let cachedIndexGzip = null;
let cachedIndexMtimeMs = 0;

function getFrontendAssets(indexPath) {
  const stat = fs.statSync(indexPath);
  if (!cachedIndexHtml || stat.mtimeMs !== cachedIndexMtimeMs) {
    cachedIndexHtml = fs.readFileSync(indexPath);
    cachedIndexGzip = zlib.gzipSync(cachedIndexHtml);
    cachedIndexMtimeMs = stat.mtimeMs;
  }
  return { raw: cachedIndexHtml, gzip: cachedIndexGzip };
}

function createResAdapter(res) {
  let customCacheControl = false;
  const origSetHeader = res.setHeader.bind(res);
  res.setHeader = (name, value) => {
    if (String(name).toLowerCase() === 'cache-control') {
      customCacheControl = true;
    }
    return origSetHeader(name, value);
  };
  res.statusCode = 200;
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    origSetHeader('Content-Type', 'application/json; charset=utf-8');
    if (!customCacheControl) {
      origSetHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
    res.end(JSON.stringify(data));
    return res;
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

async function handleRequest(req, rawRes) {
  const res = createResAdapter(rawRes);

  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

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

  // Servir logo e favicon oficiais estáticos (/logo.png e /favicon.png)
  if ((pathname === '/logo.png' || pathname === '/frontend/logo.png' || pathname === '/favicon.png' || pathname === '/favicon.ico' || pathname === '/frontend/favicon.png') && req.method === 'GET') {
    const fileName = pathname.includes('favicon') ? 'favicon.png' : 'logo.png';
    const assetPath = path.join(frontendDir, fileName);
    if (fs.existsSync(assetPath)) {
      const assetBuf = fs.readFileSync(assetPath);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Content-Length', assetBuf.length);
      return res.end(assetBuf);
    }
  }

  // Servir Frontend estático (index.html) com cache em memória e compressão Gzip
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    const assets = getFrontendAssets(indexPath);
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Vary', 'Accept-Encoding');
    if (/\bgzip\b/i.test(acceptEncoding)) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', assets.gzip.length);
      return res.end(assets.gzip);
    }
    res.setHeader('Content-Length', assets.raw.length);
    return res.end(assets.raw);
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
