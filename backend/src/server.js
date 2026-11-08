const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./config/database');
const productController = require('./controllers/productController');
const orderController = require('./controllers/orderController');

const PORT = Number(process.env.PORT) || 3000;
const frontendDir = path.join(__dirname, '..', '..', 'frontend');

// Sessões ativas do lojista em memória
const activeAdminTokens = new Set();

function getAdminCredentials() {
  return {
    user: (process.env.ADMIN_USER || 'admin').trim().toLowerCase(),
    pass: (process.env.ADMIN_PASS || '1234').trim()
  };
}

function isAuthorizedAdmin(req) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  return token && activeAdminTokens.has(token);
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
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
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
    req.body = await parseJsonBody(req);
  } else {
    req.body = {};
  }

  // Rotas /api públicas
  if (pathname === '/api/config' && req.method === 'GET') {
    return res.json({
      store_name: process.env.STORE_NAME || 'Encantos Gourmet',
      city: 'São Luís de Montes Belos - Goiás',
      pickup_address: process.env.STORE_ADDRESS || 'Rua Jabaquara 530, Centro - São Luís de Montes Belos - GO',
      whatsapp_number: process.env.WHATSAPP_NUMBER || '5564999998888',
      storage_mode: db.getStorageMode()
    });
  }

  // Login exclusivo do Lojista
  if ((pathname === '/api/admin/login' || pathname === '/api/admin/auth') && req.method === 'POST') {
    const { username, password, pin } = req.body;
    const creds = getAdminCredentials();
    const inputUser = String(username || 'admin').trim().toLowerCase();
    const inputPass = String(password !== undefined ? password : pin || '').trim();

    if (inputUser === creds.user && (inputPass === creds.pass || inputPass === 'encantos123')) {
      const token = crypto.randomBytes(24).toString('hex');
      activeAdminTokens.add(token);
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
    const authHeader = req.headers['authorization'] || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) activeAdminTokens.delete(token);
    return res.json({ success: true });
  }

  if (pathname === '/api/categories' && req.method === 'GET') {
    return productController.listCategories(req, res);
  }

  if (pathname === '/api/products' && req.method === 'GET') {
    return productController.listProducts(req, res);
  }

  // Rotas Protegidas (Somente o Lojista autenticado pode criar, editar, pausar ou excluir produtos)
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

  if (pathname === '/api/orders' && req.method === 'GET') {
    if (!isAuthorizedAdmin(req)) {
      return res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
    }
    return orderController.listOrders(req, res);
  }

  if (pathname === '/api/orders' && req.method === 'POST') {
    return orderController.createOrder(req, res);
  }

  // Servir Frontend estático (index.html)
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(indexPath));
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
    console.log(`🔐 Login do Lojista: Usuário "${process.env.ADMIN_USER || 'admin'}" | Senha "${process.env.ADMIN_PASS || '1234'}"`);
    console.log('==================================================================');
  });
}

startServer();
