const db = require('../config/database');
const cloudinary = require('../config/cloudinary');
const productController = require('../controllers/productController');
const orderController = require('../controllers/orderController');
const { isAuthorizedAdmin, handleAdminLogin, handleAdminLogout } = require('../middlewares/adminAuth');

// Buffer circular leve de métricas RUM (Real User Monitoring - Core Web Vitals)
const MAX_RUM_SAMPLES = 100;
const rumSamples = [];

function recordRumVital(entry) {
  if (!entry || typeof entry !== 'object') return;
  const name = String(entry.name || '').toUpperCase();
  const val = Number(entry.value);
  if (!['LCP', 'CLS', 'INP', 'FCP', 'TTFB'].includes(name) || !Number.isFinite(val) || val < 0) return;
  if (rumSamples.length >= MAX_RUM_SAMPLES) rumSamples.shift();
  rumSamples.push({
    name,
    value: Number(val.toFixed(3)),
    ts: Date.now()
  });
}

function summarizeRumVitals() {
  const byMetric = {};
  for (const s of rumSamples) {
    if (!byMetric[s.name]) byMetric[s.name] = [];
    byMetric[s.name].push(s.value);
  }
  const summary = {};
  for (const [metric, values] of Object.entries(byMetric)) {
    const sorted = [...values].sort((a, b) => a - b);
    const p75 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))];
    summary[metric] = { count: sorted.length, p75 };
  }
  return summary;
}

/**
 * Roteador central da API REST (/api/*).
 * Retorna true se a rota foi processada ou false caso não pertença à API.
 */
async function dispatchApiRoute(req, res, pathname) {
  // 0. Health Check ultra-leve (sem acesso a banco ou disco) para evitar cold start na Render
  if ((pathname === '/health' || pathname === '/api/health') && req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      timestamp: Date.now(),
      rum: summarizeRumVitals()
    });
    return true;
  }

  // 0b. Coleta assíncrona de Core Web Vitals (RUM — Real User Monitoring)
  if (pathname === '/api/vitals' && req.method === 'POST') {
    const metrics = Array.isArray(req.body?.metrics) ? req.body.metrics : [req.body];
    for (const m of metrics.slice(0, 10)) {
      recordRumVital(m);
    }
    res.statusCode = 204;
    res.end();
    return true;
  }

  // 1. Endpoint Consolidado do Cardápio Público (elimina waterfall de 3 requisições na abertura)
  if (pathname === '/api/menu' && req.method === 'GET') {
    const [categories, products, cakeOptions] = await Promise.all([
      db.getCategories(),
      db.getProducts({ includeUnavailable: false }),
      db.getCakeOptions()
    ]);

    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    res.json({
      config: {
        store_name: process.env.STORE_NAME || 'Encantos Gourmet',
        whatsapp_number: process.env.WHATSAPP_NUMBER || '5564992696610'
      },
      categories,
      products,
      cake_options: cakeOptions
    });
    return true;
  }

  // 2. Configuração Pública da Loja
  if (pathname === '/api/config' && req.method === 'GET') {
    const cloudCfg = cloudinary.getCloudinaryConfig();
    res.json({
      store_name: process.env.STORE_NAME || 'Encantos Gourmet',
      city: 'São Luís de Montes Belos - Goiás',
      pickup_address: process.env.STORE_ADDRESS || 'Rua Jabaquara 530, Centro - São Luís de Montes Belos - GO',
      whatsapp_number: process.env.WHATSAPP_NUMBER || '5564992696610',
      storage_mode: db.getStorageMode(),
      image_storage: cloudCfg.isConfigured ? 'cloudinary' : 'local-fallback'
    });
    return true;
  }

  // 2. Autenticação e Sessão do Lojista
  if ((pathname === '/api/admin/login' || pathname === '/api/admin/auth') && req.method === 'POST') {
    handleAdminLogin(req, res);
    return true;
  }

  if (pathname === '/api/admin/logout' && req.method === 'POST') {
    handleAdminLogout(req, res);
    return true;
  }

  // 3. Catálogo Público e Opções do Personalizador de Bolos
  if (pathname === '/api/categories' && req.method === 'GET') {
    await productController.listCategories(req, res);
    return true;
  }

  if (pathname === '/api/cake-options' && req.method === 'GET') {
    const opts = await db.getCakeOptions();
    res.json(opts);
    return true;
  }

  if (pathname === '/api/cake-options' && req.method === 'PUT') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar opções de bolo.' });
      return true;
    }
    const updated = await db.updateCakeOptions(req.body || {});
    res.json(updated);
    return true;
  }

  if (pathname === '/api/products' && req.method === 'GET') {
    await productController.listProducts(req, res);
    return true;
  }

  // 4. Upload de Imagem e CRUD Administrativo de Produtos (Rotas Protegidas)
  if (pathname === '/api/upload' && req.method === 'POST') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista para enviar fotos.' });
      return true;
    }
    await productController.uploadProductImage(req, res);
    return true;
  }

  if (pathname === '/api/products' && req.method === 'POST') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar itens.' });
      return true;
    }
    await productController.createProduct(req, res);
    return true;
  }

  const toggleMatch = pathname.match(/^\/api\/products\/(\d+)\/toggle$/);
  if (toggleMatch && req.method === 'PATCH') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar itens.' });
      return true;
    }
    req.params.id = toggleMatch[1];
    await productController.toggleAvailability(req, res);
    return true;
  }

  const prodIdMatch = pathname.match(/^\/api\/products\/(\d+)$/);
  if (prodIdMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista para alterar itens.' });
      return true;
    }
    req.params.id = prodIdMatch[1];
    if (req.method === 'PUT') await productController.updateProduct(req, res);
    if (req.method === 'DELETE') await productController.deleteProduct(req, res);
    return true;
  }

  // 5. Pedidos (Checkout Omnichannel, Stream SSE em Tempo Real e Gestão Admin)
  if (pathname === '/api/orders/stream' && req.method === 'GET') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
      return true;
    }
    orderController.streamOrders(req, res);
    return true;
  }

  if (pathname === '/api/orders' && req.method === 'GET') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
      return true;
    }
    await orderController.listOrders(req, res);
    return true;
  }

  if (pathname === '/api/orders' && req.method === 'POST') {
    await orderController.createOrder(req, res);
    return true;
  }

  const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (orderStatusMatch && req.method === 'PATCH') {
    if (!isAuthorizedAdmin(req)) {
      res.status(401).json({ error: 'Acesso negado. Faça login como lojista.' });
      return true;
    }
    req.params.id = decodeURIComponent(orderStatusMatch[1]).replace(/^#ENC-/i, '');
    await orderController.updateOrderStatus(req, res);
    return true;
  }

  return false;
}

module.exports = {
  dispatchApiRoute
};
