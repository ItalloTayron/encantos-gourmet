const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const db = require('./config/database');
const cloudinary = require('./config/cloudinary');
const productController = require('./controllers/productController');
const orderController = require('./controllers/orderController');

const PORT = Number(process.env.PORT) || 3000;
const frontendDir = path.join(__dirname, '..', '..', 'frontend');

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const revokedAdminTokens = new Map(); // token -> expiresAt (para logout explícito)
const loginAttempts = new Map(); // ip -> { count, resetAt }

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

// Limpeza periódica de tokens revogados e rate-limits expirados (evita vazamento de memória)
setInterval(() => {
  const now = Date.now();
  for (const [token, expiresAt] of revokedAdminTokens.entries()) {
    if (now > expiresAt) revokedAdminTokens.delete(token);
  }
  for (const [ip, entry] of loginAttempts.entries()) {
    if (now > entry.resetAt) loginAttempts.delete(ip);
  }
}, 15 * 60 * 1000).unref();

function safeCompare(a, b) {
  const bufA = crypto.createHash('sha256').update(String(a)).digest();
  const bufB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 10;
}

function getAdminCredentials() {
  return {
    user: (process.env.ADMIN_USER || 'admin').trim().toLowerCase(),
    pass: (process.env.ADMIN_PASS || '1234').trim()
  };
}

function getHmacSecret() {
  const creds = getAdminCredentials();
  return process.env.SESSION_SECRET || `encantos-hmac-v2:${creds.user}:${creds.pass}`;
}

/**
 * Gera um token stateless de 64 caracteres hexadecimais:
 * [12 chars hex: expiresAt (ms)][4 chars hex: nonce][48 chars hex: assinatura HMAC-SHA256]
 * Sobrevive a restarts/deploys do Render e funciona em múltiplas instâncias sem banco de sessão.
 */
function issueAdminToken(ttlMs = SESSION_TTL_MS) {
  const expiresAt = Date.now() + ttlMs;
  const expiresHex = expiresAt.toString(16).padStart(12, '0');
  const nonceHex = crypto.randomBytes(2).toString('hex');
  const headerHex = expiresHex + nonceHex; // 16 chars
  const sigHex = crypto
    .createHmac('sha256', getHmacSecret())
    .update(headerHex)
    .digest('hex')
    .slice(0, 48);
  return headerHex + sigHex; // 64 chars hex
}

function extractAdminToken(req) {
  const authHeader = req.headers['authorization'] || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (bearerToken) return bearerToken;
  if (req.query && req.query.token) return String(req.query.token).trim();
  return '';
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
  if (revokedAdminTokens.has(token)) return false;

  const headerHex = token.slice(0, 16);
  const providedSig = token.slice(16, 64);
  const expiresAt = parseInt(headerHex.slice(0, 12), 16);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
    return false;
  }

  const expectedSig = crypto
    .createHmac('sha256', getHmacSecret())
    .update(headerHex)
    .digest('hex')
    .slice(0, 48);

  return safeCompare(providedSig, expectedSig);
}

function isAuthorizedAdmin(req) {
  return verifyAdminToken(extractAdminToken(req));
}

function createResAdapter(res) {
  res.statusCode = 200;
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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

  // CORS & No-Cache Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const parsedUrl = new URL(req.url || '/', `https://encantos-gourmet-api.onrender.com`);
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

  // Rotas /api públicas
  if (pathname === '/api/config' && req.method === 'GET') {
    const cloudCfg = cloudinary.getCloudinaryConfig();
    return res.json({
      store_name: process.env.STORE_NAME || 'Encantos Gourmet',
      city: 'São Luís de Montes Belos - Goiás',
      pickup_address: process.env.STORE_ADDRESS || 'Rua Jabaquara 530, Centro - São Luís de Montes Belos - GO',
      whatsapp_number: process.env.WHATSAPP_NUMBER || '5564992696610',
      storage_mode: db.getStorageMode(),
      image_storage: cloudCfg.isConfigured ? 'cloudinary' : 'local-fallback'
    });
  }

  // Login exclusivo do Lojista
  if ((pathname === '/api/admin/login' || pathname === '/api/admin/auth') && req.method === 'POST') {
    const clientIp = getClientIp(req);
    if (isRateLimited(clientIp)) {
      return res.status(429).json({
        authenticated: false,
        error: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.'
      });
    }

    const { username, password, pin } = req.body;
    const creds = getAdminCredentials();
    const inputUser = String(username || '').trim().toLowerCase();
    const inputPass = String(password !== undefined ? password : pin || '').trim();

    if (safeCompare(inputUser, creds.user) && safeCompare(inputPass, creds.pass)) {
      loginAttempts.delete(clientIp);
      const token = issueAdminToken();
      return res.json({
        authenticated: true,
        token,
        user: creds.user
      });
    }
    return res.status(401).json({
      authenticated: false,
      error: 'Usuário ou senha incorretos. Acesso restrito ao lojista.'
    });
  }

  if (pathname === '/api/admin/logout' && req.method === 'POST') {
    const token = extractAdminToken(req);
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      const expiresAt = parseInt(token.slice(0, 12), 16) || (Date.now() + SESSION_TTL_MS);
      revokedAdminTokens.set(token, expiresAt);
    }
    return res.json({ success: true });
  }

  if (pathname === '/api/categories' && req.method === 'GET') {
    return productController.listCategories(req, res);
  }

  if (pathname === '/api/cake-options' && req.method === 'GET') {
    const opts = await db.getCakeOptions();
    return res.json(opts);
  }

  if (pathname === '/api/cake-options' && req.method === 'PUT') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar opções de bolo.' });
    }
    const updated = await db.updateCakeOptions(req.body || {});
    return res.json(updated);
  }

  if (pathname === '/api/products' && req.method === 'GET') {
    return productController.listProducts(req, res);
  }

  // Rotas Protegidas (Somente o Lojista autenticado pode fazer upload, criar, editar, pausar ou excluir produtos)
  if (pathname === '/api/upload' && req.method === 'POST') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista para enviar fotos.' });
    }
    return productController.uploadProductImage(req, res);
  }

  if (pathname === '/api/products' && req.method === 'POST') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar itens.' });
    }
    return productController.createProduct(req, res);
  }

  const toggleMatch = pathname.match(/^\/api\/products\/(\d+)\/toggle$/);
  if (toggleMatch && req.method === 'PATCH') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar itens.' });
    }
    req.params.id = toggleMatch[1];
    return productController.toggleAvailability(req, res);
  }

  const prodIdMatch = pathname.match(/^\/api\/products\/(\d+)$/);
  if (prodIdMatch) {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar itens.' });
    }
    req.params.id = prodIdMatch[1];
    if (req.method === 'PUT') return productController.updateProduct(req, res);
    if (req.method === 'DELETE') return productController.deleteProduct(req, res);
  }

  if (pathname === '/api/orders/stream' && req.method === 'GET') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
    }
    return orderController.streamOrders(req, res);
  }

  if (pathname === '/api/orders' && req.method === 'GET') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
    }
    return orderController.listOrders(req, res);
  }

  if (pathname === '/api/orders' && req.method === 'POST') {
    return orderController.createOrder(req, res);
  }

  const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (orderStatusMatch && req.method === 'PATCH') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
    }
    req.params.id = decodeURIComponent(orderStatusMatch[1]).replace(/^#ENC-/i, '');
    return orderController.updateOrderStatus(req, res);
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
    console.log(`🍰 Encantos Gourmet — Cardápio Digital & Admin CMS`);
    console.log(`📍 São Luís de Montes Belos - GO (Rua Jabaquara 530, Centro)`);
    console.log(`🗄️  Modo de Persistência: ${db.getStorageMode()}`);
    console.log(`🚀 Servidor rodando na porta ${PORT} (https://encantos-gourmet-api.onrender.com)`);
    console.log(`🔐 Login do Lojista configurado para o usuário: "${process.env.ADMIN_USER || 'admin'}"`);
    console.log('==================================================================');
  });
}

startServer();
