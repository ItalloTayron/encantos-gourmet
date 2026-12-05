const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const LOCAL_DB_PATH = path.join(ROOT_DIR, 'backend', 'data', 'local-db.json');
const BACKUP_DB_PATH = path.join(ROOT_DIR, 'backend', 'data', 'local-db.backup-qa.json');
const FRONTEND_HTML_PATH = path.join(ROOT_DIR, 'frontend', 'index.html');
const SCHEMA_SQL_PATH = path.join(ROOT_DIR, 'backend', 'schema.sql');
const TEST_PORT = 3456;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

let serverProcess = null;
let hadOriginalDb = false;

function request(method, urlPath, { body = null, headers = {}, rawBody = null } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE_URL);
    const payload = rawBody !== null ? rawBody : (body !== null ? JSON.stringify(body) : null);
    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (payload !== null && !reqHeaders['Content-Length']) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: reqHeaders
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch (e) {}
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: data,
            json
          });
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function waitForServer(maxWaitMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    try {
      const res = await request('GET', '/api/config');
      if (res.status === 200) return;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Servidor de teste não iniciou a tempo.');
}

/**
 * Cria um ambiente DOM simulado leve para executar e testar a lógica real do frontend (index.html)
 */
function createFrontendHarness({ searchParams = '' } = {}) {
  const html = fs.readFileSync(FRONTEND_HTML_PATH, 'utf8');
  const scriptMatch = html.match(/<!-- JAVASCRIPT LOGIC -->\s*<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Bloco principal <script> não encontrado em frontend/index.html');
  const scriptCode = scriptMatch[1];

  const elements = new Map();
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) set.delete(c);
          else set.add(c);
        } else if (force) set.add(c);
        else set.delete(c);
      },
      contains: (c) => set.has(c)
    };
  };

  function getEl(id) {
    if (!elements.has(id)) {
      let _innerHTML = '';
      elements.set(id, {
        id,
        value: '',
        innerText: '',
        get innerHTML() {
          return _innerHTML;
        },
        set innerHTML(val) {
          _innerHTML = String(val);
          if (_innerHTML === '') {
            this.children = [];
          }
        },
        src: '',
        type: 'text',
        disabled: false,
        style: { display: 'block' },
        dataset: {},
        children: [],
        classList: makeClassList(id.includes('modal') || id.includes('drawer') || id.includes('error') ? ['hidden'] : []),
        appendChild(child) {
          this.children.push(child);
          _innerHTML += child.innerHTML || '';
        },
        focus() {},
        querySelector() {
          return { innerText: '' };
        }
      });
    }
    return elements.get(id);
  }

  // Inicializa valores padrão de selects/inputs do HTML
  getEl('order-type').value = 'delivery';
  getEl('client-neighborhood').value = 'Centro';
  getEl('payment-method').value = 'Pix';
  getEl('cake-massa').value = 'Massa Pão de Ló Branco Amanteigado';

  let radioSizeChecked = { value: 'P (Aprox. 1.5kg - 12 fatias)', dataset: { price: '95' } };
  let recheiosCheckedList = [{ value: 'Ninho Trufado com Morangos' }];
  let openedUrls = [];
  let alerts = [];
  const keydownListeners = [];

  const storageMap = new Map();
  const sessionMap = new Map();

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Set,
    Map,
    RegExp,
    URLSearchParams,
    encodeURIComponent,
    parseFloat,
    isNaN,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    alert: (msg) => alerts.push(msg),
    confirm: () => true,
    prompt: () => 'Massa Pistache Premium',
    fetch: async (url, opts) => {
      const parsed = new URL(url);
      const localRes = await request(opts?.method || 'GET', parsed.pathname + parsed.search, {
        rawBody: opts?.body || null,
        headers: opts?.headers || {}
      });
      return {
        ok: localRes.status >= 200 && localRes.status < 300,
        status: localRes.status,
        json: async () => localRes.json
      };
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    sessionStorage: {
      getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
      setItem: (k, v) => sessionMap.set(k, String(v)),
      removeItem: (k) => sessionMap.delete(k)
    },
    window: {
      location: { search: searchParams },
      scrollTo: () => {},
      open: (url) => openedUrls.push(url),
      addEventListener: (evt, fn) => {
        if (evt === 'keydown') keydownListeners.push(fn);
      }
    },
    document: {
      head: {
        appendChild: (el) => {
          if (el && el.tagName === 'SCRIPT' && el.src) {
            const cleanSrc = String(el.src).split('?')[0].replace(/^https?:\/\/[^/]+\//, '');
            const scriptFile = path.join(ROOT_DIR, 'frontend', cleanSrc);
            if (fs.existsSync(scriptFile)) {
              vm.runInContext(fs.readFileSync(scriptFile, 'utf8'), sandbox);
              if (typeof el.onload === 'function') el.onload();
              return;
            }
          }
          if (el && typeof el.onerror === 'function') el.onerror();
        }
      },
      getElementById: (id) => getEl(id),
      createElement: (tag) => ({
        tagName: tag.toUpperCase(),
        className: '',
        innerHTML: '',
        innerText: '',
        value: '',
        onclick: null
      }),
      querySelector: (sel) => {
        if (sel === 'input[name="cake-size"]:checked') return radioSizeChecked;
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === 'input[name="cake-recheio"]:checked') return recheiosCheckedList;
        return [];
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(
    `${scriptCode}\n;globalThis.__state = { get products() { return products; }, get cart() { return cart; }, get orders() { return orders; }, get cakeSizes() { return cakeSizes; }, get cakeMassas() { return cakeMassas; }, get cakeRecheios() { return cakeRecheios; }, get isAdminAuthenticated() { return isAdminAuthenticated; }, get adminToken() { return adminToken; }, get currentFilter() { return currentFilter; } };`,
    sandbox
  );

  return {
    sandbox,
    getEl,
    setCakeSize: (value, price) => {
      radioSizeChecked = { value, dataset: { price: String(price) } };
    },
    setCheckedRecheios: (values) => {
      recheiosCheckedList = values.map((v) => ({ value: v }));
    },
    triggerKeydown: (key) => {
      keydownListeners.forEach((fn) => fn({ key }));
    },
    getOpenedUrls: () => openedUrls,
    getAlerts: () => alerts
  };
}

before(async () => {
  if (fs.existsSync(LOCAL_DB_PATH)) {
    hadOriginalDb = true;
    fs.copyFileSync(LOCAL_DB_PATH, BACKUP_DB_PATH);
  }

  serverProcess = spawn(process.execPath, [path.join(ROOT_DIR, 'backend', 'src', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DATABASE_URL: '',
      ADMIN_USER: 'qa_admin',
      ADMIN_PASS: 'qa_secret_2026',
      WHATSAPP_NUMBER: '5564992696610'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await waitForServer();
});

after(() => {
  if (serverProcess) {
    serverProcess.kill();
  }
  if (hadOriginalDb && fs.existsSync(BACKUP_DB_PATH)) {
    fs.copyFileSync(BACKUP_DB_PATH, LOCAL_DB_PATH);
    fs.unlinkSync(BACKUP_DB_PATH);
  }
});

describe('1. Configuração Pública & Cabeçalhos HTTP (/api/config e CORS)', () => {
  test('GET /api/config retorna dados da loja e modo de armazenamento local-json-fallback', async () => {
    const res = await request('GET', '/api/config');
    assert.equal(res.status, 200);
    assert.equal(res.json.store_name, 'Encantos Gourmet');
    assert.equal(res.json.whatsapp_number, '5564992696610');
    assert.equal(res.json.storage_mode, 'local-json-fallback');
    assert.match(res.headers['content-type'], /application\/json/);
    assert.match(res.headers['cache-control'], /no-store/);
  });

  test('OPTIONS /api/products responde 204 com cabeçalhos CORS adequados', async () => {
    const res = await request('OPTIONS', '/api/products');
    assert.equal(res.status, 204);
    assert.equal(res.headers['access-control-allow-origin'], '*');
    assert.match(res.headers['access-control-allow-methods'], /PATCH/);
  });

  test('GET / serve o HTML do frontend com status 200 e suporta compressão Gzip (~83% menor)', async () => {
    const res = await request('GET', '/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /Encantos Gourmet/);

    const gzipRes = await request('GET', '/', {
      headers: { 'Accept-Encoding': 'gzip' }
    });
    assert.equal(gzipRes.status, 200);
    assert.equal(gzipRes.headers['content-encoding'], 'gzip');
    assert.ok(
      Number(gzipRes.headers['content-length']) < 35000,
      `HTML comprimido com Gzip deve ter menos de 35 KB, mas retornou ${gzipRes.headers['content-length']} bytes`
    );
  });
});

describe('2. Autenticação, Autorização e Controle de Sessão (/api/admin/*)', () => {
  let validToken = '';

  test('Bloqueia acesso não autenticado às rotas protegidas de produtos e pedidos (401)', async () => {
    const postProd = await request('POST', '/api/products', {
      body: { category_id: 1, name: 'Invasão', price: 10 },
      headers: { 'x-forwarded-for': '10.0.0.1' }
    });
    assert.equal(postProd.status, 401);

    const putProd = await request('PUT', '/api/products/1', {
      body: { name: 'Alterado sem auth' }
    });
    assert.equal(putProd.status, 401);

    const patchProd = await request('PATCH', '/api/products/1/toggle', {
      body: { available: false }
    });
    assert.equal(patchProd.status, 401);

    const delProd = await request('DELETE', '/api/products/1');
    assert.equal(delProd.status, 401);

    const getOrders = await request('GET', '/api/orders');
    assert.equal(getOrders.status, 401);

    const patchOrder = await request('PATCH', '/api/orders/1041/status', {
      body: { status: 'Concluído' }
    });
    assert.equal(patchOrder.status, 401);
  });

  test('Rejeita login com credenciais inválidas (401)', async () => {
    const res = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'wrong_password' },
      headers: { 'x-forwarded-for': '10.0.0.2' }
    });
    assert.equal(res.status, 401);
    assert.equal(res.json.authenticated, false);
  });

  test('Autentica lojista com credenciais válidas e emite token de 64 chars hex', async () => {
    const res = await request('POST', '/api/admin/login', {
      body: { username: 'QA_ADMIN', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.0.3' }
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.authenticated, true);
    assert.match(res.json.token, /^[a-f0-9]{64}$/);
    validToken = res.json.token;
  });

  test('Permite consultar pedidos com token válido e revoga acesso imediatamente após logout', async () => {
    const ordersBefore = await request('GET', '/api/orders', {
      headers: { Authorization: `Bearer ${validToken}` }
    });
    assert.equal(ordersBefore.status, 200);
    assert.ok(Array.isArray(ordersBefore.json));

    const logoutRes = await request('POST', '/api/admin/logout', {
      headers: { Authorization: `Bearer ${validToken}` }
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.success, true);

    const ordersAfter = await request('GET', '/api/orders', {
      headers: { Authorization: `Bearer ${validToken}` }
    });
    assert.equal(ordersAfter.status, 401);
  });

  test('Aplica Rate Limiting (HTTP 429) após 10 tentativas de login do mesmo IP', async () => {
    const attackerIp = '192.168.99.99';
    for (let i = 1; i <= 10; i++) {
      const res = await request('POST', '/api/admin/login', {
        body: { username: 'admin', password: 'bad' },
        headers: { 'x-forwarded-for': attackerIp }
      });
      assert.equal(res.status, 401);
    }
    const blockedRes = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': attackerIp }
    });
    assert.equal(blockedRes.status, 429);
  });
});

describe('3. Catálogo, Categorias e CRUD de Produtos (/api/categories e /api/products)', () => {
  let adminToken = '';
  let createdProductId = null;

  before(async () => {
    const res = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.1.1' }
    });
    adminToken = res.json.token;
  });

  test('GET /api/categories retorna as 5 categorias oficiais incluindo Bebidas', async () => {
    const res = await request('GET', '/api/categories');
    assert.equal(res.status, 200);
    assert.equal(res.json.length, 5);
    const slugs = res.json.map((c) => c.slug);
    assert.deepEqual(slugs, ['bolos', 'salgados', 'doces', 'kits', 'bebidas']);
  });

  test('GET /api/products filtra por categoria (category=bebidas)', async () => {
    const res = await request('GET', '/api/products?category=bebidas');
    assert.equal(res.status, 200);
    assert.ok(res.json.length >= 2);
    assert.ok(res.json.every((p) => p.category_slug === 'bebidas'));
  });

  test('POST /api/products valida campos obrigatórios (400)', async () => {
    const res = await request('POST', '/api/products', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { category_id: 1, name: '' }
    });
    assert.equal(res.status, 400);
  });

  test('Fluxo completo CRUD de Produto: criar (201) -> atualizar (200) -> pausar (200) -> ocultar da vitrine -> excluir (200)', async () => {
    const createRes = await request('POST', '/api/products', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        category_id: 3,
        name: 'Trufa de Pistache QA',
        description: 'Trufa artesanal de teste',
        price: 8.5,
        available: true
      }
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.json.name, 'Trufa de Pistache QA');
    assert.equal(createRes.json.price, 8.5);
    createdProductId = createRes.json.id;

    const updateRes = await request('PUT', `/api/products/${createdProductId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: 'Trufa de Pistache Iraniano QA', price: 9.75 }
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.json.name, 'Trufa de Pistache Iraniano QA');
    assert.equal(updateRes.json.price, 9.75);

    const toggleRes = await request('PATCH', `/api/products/${createdProductId}/toggle`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { available: false }
    });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.json.available, false);

    const publicList = await request('GET', '/api/products');
    assert.ok(!publicList.json.some((p) => p.id === createdProductId));

    const unauthAllList = await request('GET', '/api/products?all=true');
    assert.ok(!unauthAllList.json.some((p) => p.id === createdProductId));

    const adminList = await request('GET', '/api/products?all=true', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.ok(adminList.json.some((p) => p.id === createdProductId));

    const delRes = await request('DELETE', `/api/products/${createdProductId}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.success, true);

    const delAgain = await request('DELETE', `/api/products/${createdProductId}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delAgain.status, 404);
  });

  test('[VALORES-LIMITE / BUG CHECK] POST /api/products deve rejeitar preço negativo ou zero', async () => {
    const res = await request('POST', '/api/products', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        category_id: 1,
        name: 'Produto Preço Negativo Bug',
        price: -50
      }
    });
    if (res.status === 201 && res.json?.id) {
      await request('DELETE', `/api/products/${res.json.id}`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
    }
    assert.equal(res.status, 400, `Esperado HTTP 400 para preço negativo (-50), mas a API retornou HTTP ${res.status}`);
  });
});

describe('4. Checkout Omnichannel, Regras de Preço e Gestão de Pedidos (/api/orders)', () => {
  let adminToken = '';

  before(async () => {
    const res = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.2.1' }
    });
    adminToken = res.json.token;
  });

  test('Rejeita pedido sem campos obrigatórios, modalidade inválida ou sacola vazia (400)', async () => {
    const emptyFields = await request('POST', '/api/orders', { body: {} });
    assert.equal(emptyFields.status, 400);

    const invalidType = await request('POST', '/api/orders', {
      body: {
        customer_name: 'João',
        customer_phone: '64999999999',
        delivery_type: 'drone',
        payment_method: 'Pix',
        items: [{ id: 1, quantity: 1 }]
      }
    });
    assert.equal(invalidType.status, 400);

    const emptyBag = await request('POST', '/api/orders', {
      body: {
        customer_name: 'João',
        customer_phone: '64999999999',
        delivery_type: 'pickup',
        payment_method: 'Pix',
        items: []
      }
    });
    assert.equal(emptyBag.status, 400);
  });

  test('Valida endereço mínimo para delivery e número da mesa para consumo no local (400)', async () => {
    const shortAddr = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Cliente Delivery',
        customer_phone: '64999999999',
        delivery_type: 'delivery',
        address: 'Rua',
        payment_method: 'Pix',
        items: [{ id: 1, quantity: 1 }]
      }
    });
    assert.equal(shortAddr.status, 400);

    const missingTable = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Cliente Mesa',
        customer_phone: '64999999999',
        delivery_type: 'table',
        payment_method: 'Pix',
        items: [{ id: 1, quantity: 1 }]
      }
    });
    assert.equal(missingTable.status, 400);
  });

  test('Cria pedido Delivery recalculando preço real do catálogo (proteção contra manipulação de preço no payload) + taxa de R$ 5,00', async () => {
    const res = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Maria Teste QA',
        customer_phone: '(64) 99269-6610',
        delivery_type: 'delivery',
        address: 'Rua Goiás, 150 - Centro',
        payment_method: 'Pix',
        items: [{ id: 1, name: 'Bolo Manipulado', price: 0.01, quantity: 2 }]
      }
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.order.total_amount, 225.00);
    assert.match(res.json.whatsapp_url, /^https:\/\/wa\.me\/5564992696610\?text=/);
  });

  test('Cria pedido Retirada (pickup) e Consumo na Mesa (table) sem taxa de entrega', async () => {
    const pickupRes = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Carlos Retirada',
        customer_phone: '(64) 98888-7777',
        delivery_type: 'pickup',
        payment_method: 'Cartão de Crédito',
        items: [{ id: 9, quantity: 2 }]
      }
    });
    assert.equal(pickupRes.status, 201);
    assert.equal(pickupRes.json.order.total_amount, 24.00);

    const tableRes = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Fernanda Mesa',
        customer_phone: '(64) 97777-6666',
        delivery_type: 'table',
        table_number: '04',
        payment_method: 'Dinheiro',
        items: [{ id: 10, quantity: 1 }]
      }
    });
    assert.equal(tableRes.status, 201);
    assert.equal(tableRes.json.order.total_amount, 6.50);
    assert.equal(tableRes.json.order.address, 'Mesa 04');
  });

  test('[SEGURANÇA / REGRA DE NEGÓCIO] Item customizado com ID inexistente não deve permitir preço zero ou arbitrário sem validação', async () => {
    const res = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Teste Custom Price Tampering',
        customer_phone: '64999999999',
        delivery_type: 'pickup',
        payment_method: 'Pix',
        items: [{ id: 'custom-cake', name: 'Bolo Personalizado 4kg', price: 0.01, quantity: 1 }]
      }
    });
    assert.equal(res.status, 201);
    assert.ok(
      res.json.order.total_amount >= 95,
      `Brecha de manipulação de preço detectada: pedido customizado aceito por R$ ${res.json.order.total_amount}`
    );
  });

  test('Atualiza status do pedido (PATCH /api/orders/:id/status) e rejeita status inválido', async () => {
    const listRes = await request('GET', '/api/orders', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const targetOrderId = listRes.json[0].id;

    const badStatus = await request('PATCH', `/api/orders/${targetOrderId}/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { status: 'Cancelado Pelo Hacker' }
    });
    assert.equal(badStatus.status, 400);

    const okStatus = await request('PATCH', `/api/orders/${targetOrderId}/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { status: 'Saiu para Entrega' }
    });
    assert.equal(okStatus.status, 200);
    assert.equal(okStatus.json.status, 'Saiu para Entrega');
  });

  test('Rejeita payload acima de 2 MB com HTTP 413 (Proteção DoS)', async () => {
    const hugeString = 'A'.repeat(2.2 * 1024 * 1024);
    try {
      const res = await request('POST', '/api/orders', {
        rawBody: JSON.stringify({ data: hugeString })
      });
      assert.equal(res.status, 413);
    } catch (err) {
      assert.match(err.code || err.message, /ECONNRESET|EPIPE|socket hang up/i);
    }
  });
});

describe('5. Fluxos Ponta a Ponta (E2E UI) & Regras de Negócio do Frontend (frontend/index.html)', () => {
  test('Filtro de categorias ("all", "bebidas", "bolos") e busca em tempo real + estado vazio', () => {
    const ui = createFrontendHarness();
    ui.sandbox.filterCategory('all');
    assert.equal(ui.getEl('product-grid').children.length, 10);

    ui.sandbox.filterCategory('bebidas');
    assert.equal(ui.getEl('product-grid').children.length, 2);

    ui.getEl('search-input').value = 'maracujá';
    ui.sandbox.handleSearch();
    assert.equal(ui.getEl('product-grid').children.length, 1);

    ui.getEl('search-input').value = 'produto-inexistente-xyz';
    ui.sandbox.handleSearch();
    assert.match(ui.getEl('product-grid').innerHTML, /Nenhum produto encontrado nesta categoria/);
  });

  test('Auto-preenchimento de Consumo na Mesa via QR Code (?mesa=07)', () => {
    const ui = createFrontendHarness({ searchParams: '?mesa=07' });
    ui.sandbox.checkUrlMesaParam();
    assert.equal(ui.getEl('order-type').value, 'table');
    assert.equal(ui.getEl('client-table').value, 'Mesa 07');
    assert.equal(ui.getEl('checkout-delivery').innerText, 'R$ 0,00');
  });

  test('Ciclo de vida da Sacola: adicionar produto via modal, alterar quantidades (+ / -) e esvaziar sacola', () => {
    const ui = createFrontendHarness();
    ui.sandbox.renderCartItems();
    assert.equal(ui.getEl('checkout-btn').disabled, true);
    assert.match(ui.getEl('cart-items-container').innerHTML, /Sua sacola está vazia/);

    ui.sandbox.openProductModal(3); // Coxinha Gourmet R$ 45,00
    ui.getEl('modal-observacao').value = 'Bem quentinha';
    try {
      ui.sandbox.addModalItemToCart();
    } catch (e) {
      // Ignora no setup o TypeError da linha 1370 após cart.push para testar o ciclo da sacola isoladamente
    }

    assert.equal(ui.sandbox.__state.cart.length, 1);
    assert.equal(ui.getEl('cart-counter').innerText, 1);

    ui.sandbox.toggleCartDrawer(true);
    assert.equal(ui.getEl('checkout-btn').disabled, false);
    assert.equal(ui.getEl('cart-subtotal').innerText, 'R$ 45,00');
    assert.equal(ui.getEl('cart-total').innerText, 'R$ 50,00');

    // Incrementa quantidade para 2
    ui.sandbox.changeQty(0, 1);
    assert.equal(ui.getEl('cart-counter').innerText, 2);
    assert.equal(ui.getEl('cart-subtotal').innerText, 'R$ 90,00');

    // Decrementa duas vezes até remover item
    ui.sandbox.changeQty(0, -1);
    ui.sandbox.changeQty(0, -1);
    assert.equal(ui.sandbox.__state.cart.length, 0);
    assert.equal(ui.getEl('checkout-btn').disabled, true);
  });

  test('[ERRO DE EXECUÇÃO JS / BUG CHECK] addModalItemToCart() não deve lançar TypeError ao exibir Toast após closeProductModal()', () => {
    const ui = createFrontendHarness();
    ui.sandbox.openProductModal(3);
    assert.doesNotThrow(
      () => ui.sandbox.addModalItemToCart(),
      TypeError,
      'closeProductModal() define selectedProductForModal = null na linha 1336 antes de showToast() ler selectedProductForModal.name na linha 1370'
    );
  });

  test('Bloqueio de acesso à aba Painel Lojista quando não autenticado (abre modal de login)', () => {
    const ui = createFrontendHarness();
    ui.sandbox.switchTab('admin');
    assert.equal(ui.getEl('admin-login-modal').classList.contains('hidden'), false);
  });

  test('[REGRA DE NEGÓCIO / BUG CHECK] Seleção de variante "Aprox. 2.5kg (R$ 170)" no modal deve atualizar o preço do item na sacola para R$ 170,00', () => {
    const ui = createFrontendHarness();
    ui.sandbox.openProductModal(1); // Bolo Trufado (base 1.5kg = R$ 110, opção 2.5kg = R$ 170)
    // Simula o usuário selecionando a opção de 2.5kg no <select id="modal-opt-0">
    ui.getEl('modal-opt-0').value = 'Aprox. 2.5kg (R$ 170)';
    try {
      ui.sandbox.addModalItemToCart();
    } catch (e) {}

    const itemAdded = ui.sandbox.__state.cart[0];
    assert.equal(
      itemAdded.price,
      170,
      `O cliente selecionou "${itemAdded.details.trim()}", mas o item entrou na sacola com preço R$ ${itemAdded.price.toFixed(2)} em vez de R$ 170,00`
    );
  });

  test('[REGRA DE NEGÓCIO / BUG CHECK] Personalizador de Bolos ("Montar Bolo") deve limitar seleção a apenas 1 recheio conforme especificado na UI', () => {
    const ui = createFrontendHarness();
    // Tenta marcar múltiplos recheios simultaneamente (a UI diz "Selecione apenas 1")
    ui.setCheckedRecheios([
      'Ninho Trufado com Morangos',
      'Brigadeiro Gourmet Belga',
      'Doce de Leite com Nozes Artesanais',
      'Dois Amores (Preto e Branco)'
    ]);
    ui.sandbox.addCustomCakeToCart();

    const cakeItem = ui.sandbox.__state.cart[0];
    const recheiosPart = cakeItem.details.split('Recheios: ')[1]?.split(' |')[0] || '';
    const selectedCount = recheiosPart.split(', ').filter(Boolean).length;
    assert.equal(
      selectedCount,
      1,
      `A regra "Selecione apenas 1 recheio" não foi aplicada: o sistema permitiu adicionar um bolo com ${selectedCount} recheios (${recheiosPart})`
    );
  });

  test('[REGRA DE NEGÓCIO / BUG CHECK] Taxa de entrega no Checkout deve respeitar o valor do bairro selecionado (ex: Setor Sul R$ 8,00)', () => {
    const ui = createFrontendHarness();
    ui.sandbox.openProductModal(6); // Brigadeiros R$ 32,00
    try {
      ui.sandbox.addModalItemToCart();
    } catch (e) {}

    ui.getEl('order-type').value = 'delivery';
    ui.getEl('client-neighborhood').value = 'Setor Sul'; // Label no HTML: "Setor Sul (R$ 8,00)"
    ui.sandbox.toggleDeliveryFields();

    assert.equal(
      ui.getEl('checkout-delivery').innerText,
      'R$ 8,00',
      `Para "Setor Sul (R$ 8,00)", a taxa exibida foi ${ui.getEl('checkout-delivery').innerText} (taxa fixa de R$ 5,00 hardcoded)`
    );
  });

  test('[VALIDAÇÃO DE FORMULÁRIO / BUG CHECK] Checkout Delivery não deve aceitar endereço vazio concatenado apenas com o bairro (", Centro")', async () => {
    const ui = createFrontendHarness();
    ui.sandbox.openProductModal(6);
    try {
      ui.sandbox.addModalItemToCart();
    } catch (e) {}

    ui.getEl('client-name').value = 'Cliente Sem Rua';
    ui.getEl('client-phone').value = '(64) 99269-6610';
    ui.getEl('order-type').value = 'delivery';
    ui.getEl('client-address').value = ''; // Endereço deixado em branco!
    ui.getEl('client-neighborhood').value = 'Centro';

    await ui.sandbox.submitOrder({ preventDefault: () => {} });
    assert.equal(
      ui.sandbox.__state.cart.length,
      1,
      `O checkout permitiu finalizar pedido Delivery com campo de endereço vazio (enviou "${ui.sandbox.__state.orders[0]?.address}")`
    );
  });
});

describe('6. Segurança Frontend (XSS), Acessibilidade (A11y) e Paridade de Banco (schema.sql)', () => {
  test('[SEGURANÇA XSS / BUG CHECK] Funções de renderização de produtos devem escapar HTML malicioso (escapeHtml)', () => {
    const ui = createFrontendHarness();
    const xssPayload = '<img src=x onerror="window.__xssExecuted=true">';
    ui.sandbox.__state.products.unshift({
      id: 999,
      name: xssPayload,
      category: 'bolos',
      price: 50,
      desc: xssPayload,
      image: 'https://placehold.co/100',
      available: true,
      options: []
    });

    ui.sandbox.renderProducts(ui.sandbox.__state.products);
    const renderedHtml = ui.getEl('product-grid').innerHTML;
    assert.ok(
      !renderedHtml.includes('<img src=x onerror="window.__xssExecuted=true">'),
      'Vulnerabilidade Stored/DOM XSS detectada em renderProducts(): prod.name e prod.desc são inseridos em innerHTML sem escapeHtml()'
    );
  });

  test('Botões clicáveis de WhatsApp e Instagram estão presentes na aba Contato e no Rodapé com links corretos', () => {
    const html = fs.readFileSync(FRONTEND_HTML_PATH, 'utf8');
    const waLinks = html.match(/href="https:\/\/wa\.me\/5564992696610"/g) || [];
    const igLinks = html.match(/href="https:\/\/www\.instagram\.com\/encantosgourmetgo"/g) || [];
    assert.ok(waLinks.length >= 2, 'Link oficial do WhatsApp deve estar presente em Contato e no Rodapé');
    assert.ok(igLinks.length >= 2, 'Link oficial do Instagram deve estar presente em Contato e no Rodapé');
    assert.match(html, /fa-solid fa-comments/, 'Ícone de Canais Oficiais (fa-comments) deve estar presente');
  });

  test('[ACESSIBILIDADE A11Y / BUG CHECK] Modais devem possuir role="dialog" e botões somente-ícone devem ter aria-label', () => {
    const html = fs.readFileSync(FRONTEND_HTML_PATH, 'utf8');
    const hasDialogRole = /role="dialog"/.test(html);
    const hasAriaLabels = /aria-label="/.test(html);
    assert.ok(
      hasDialogRole && hasAriaLabels,
      `Lacuna de acessibilidade em frontend/index.html: role="dialog" (${hasDialogRole}) e aria-label em botões de fechar/ação (${hasAriaLabels}) ausentes`
    );
  });

  test('[PARIDADE DE DADOS / BUG CHECK] Seed do PostgreSQL (backend/schema.sql) deve ter categorias coerentes e incluir produtos da categoria Bebidas', () => {
    const sql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
    // Em schema.sql, categoria 1 é 'Bolos & Tortas' e categoria 2 é 'Salgados & Assados', mas o seed insere Coxinhas na categoria 1 e Bolos na categoria 2!
    const coxinhaInCat1 = /\(1,\s*'Cento de Coxinhas/.test(sql);
    const hasCategory5Seed = /\(5,\s*'/.test(sql);
    assert.ok(
      !coxinhaInCat1 && hasCategory5Seed,
      `Inconsistência em backend/schema.sql: Coxinhas cadastradas na category_id=1 (Bolos)=${coxinhaInCat1}, e produtos de Bebidas (category_id=5) presentes=${hasCategory5Seed}`
    );
  });

  test('Integração Cloudinary: assinatura SHA-1 oficial, bloqueio 401 sem login e validação 400/200 em POST /api/upload', async () => {
    const cloudinary = require('../backend/src/config/cloudinary');
    // Verifica geração determinística da assinatura SHA-1 do Cloudinary
    const sig = cloudinary.generateSignature({ folder: 'encantos-gourmet', timestamp: 1700000000 }, 'my_secret');
    assert.match(sig, /^[a-f0-9]{40}$/);

    // 1. Sem autenticação deve bloquear com 401
    const unauthRes = await request('POST', '/api/upload', {
      body: { image: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }
    });
    assert.equal(unauthRes.status, 401);

    // 2. Com autenticação de lojista
    const loginRes = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.9.1' }
    });
    const token = loginRes.json.token;

    // 3. Rejeita imagem inválida (400)
    const badImg = await request('POST', '/api/upload', {
      headers: { Authorization: `Bearer ${token}` },
      body: { image: 'texto-invalido-nao-base64' }
    });
    assert.equal(badImg.status, 400);

    // 4. Aceita imagem base64 válida (200)
    const validImg = await request('POST', '/api/upload', {
      headers: { Authorization: `Bearer ${token}` },
      body: { image: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }
    });
    assert.equal(validImg.status, 200);
    assert.ok(validImg.json.url);
  });

  test('Cloudinary Config & Mock HTTPS Upload: suporta CLOUDINARY_URL, Secret Files, modo signed/unsigned e trata erro de upload', async () => {
    const https = require('node:https');
    const { EventEmitter } = require('node:events');
    const cloudinary = require('../backend/src/config/cloudinary');

    const prevUrl = process.env.CLOUDINARY_URL;
    const prevName = process.env.CLOUDINARY_CLOUD_NAME;
    const prevKey = process.env.CLOUDINARY_API_KEY;
    const prevSecret = process.env.CLOUDINARY_API_SECRET;

    try {
      // 1. Parse de CLOUDINARY_URL
      process.env.CLOUDINARY_URL = 'cloudinary://987654321:super_secret_abc@encantos_cloud_qa';
      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;

      const cfg = cloudinary.getCloudinaryConfig();
      assert.equal(cfg.isConfigured, true);
      assert.equal(cfg.mode, 'signed');
      assert.equal(cfg.cloudName, 'encantos_cloud_qa');
      assert.equal(cfg.apiKey, '987654321');
      assert.equal(cfg.apiSecret, 'super_secret_abc');

      // 2. Mock de https.request para testar uploadToCloudinary (sucesso e falha)
      const origRequest = https.request;
      let capturedOptions = null;
      let capturedPayload = null;
      let mockStatus = 200;
      let mockResponseObj = {
        secure_url: 'https://res.cloudinary.com/encantos_cloud_qa/image/upload/v170000/encantos-gourmet/foto_bolo.jpg',
        public_id: 'encantos-gourmet/foto_bolo',
        width: 800,
        height: 600,
        format: 'jpg'
      };

      https.request = (options, callback) => {
        capturedOptions = options;
        const reqEmitter = new EventEmitter();
        reqEmitter.write = (data) => {
          capturedPayload = JSON.parse(data);
        };
        reqEmitter.destroy = () => {};
        reqEmitter.end = () => {
          const resEmitter = new EventEmitter();
          resEmitter.statusCode = mockStatus;
          callback(resEmitter);
          process.nextTick(() => {
            resEmitter.emit('data', JSON.stringify(mockResponseObj));
            resEmitter.emit('end');
          });
        };
        return reqEmitter;
      };

      try {
        const upRes = await cloudinary.uploadToCloudinary('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
        assert.equal(upRes.provider, 'cloudinary');
        assert.equal(
          upRes.url,
          'https://res.cloudinary.com/encantos_cloud_qa/image/upload/v170000/encantos-gourmet/foto_bolo.jpg'
        );
        assert.equal(capturedOptions.hostname, 'api.cloudinary.com');
        assert.equal(capturedOptions.path, '/v1_1/encantos_cloud_qa/image/upload');
        assert.equal(capturedPayload.api_key, '987654321');
        assert.equal(capturedPayload.folder, 'encantos-gourmet');
        assert.match(capturedPayload.signature, /^[a-f0-9]{40}$/);

        // Simula falha de assinatura inválida no Cloudinary (HTTP 401)
        mockStatus = 401;
        mockResponseObj = { error: { message: 'Invalid Signature QA Test' } };
        await assert.rejects(
          () => cloudinary.uploadToCloudinary('data:image/jpeg;base64,/9j/4AAQSkZJRg=='),
          /Invalid Signature QA Test/
        );
      } finally {
        https.request = origRequest;
      }
    } finally {
      if (prevUrl !== undefined) process.env.CLOUDINARY_URL = prevUrl;
      else delete process.env.CLOUDINARY_URL;
      if (prevName !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevName;
      if (prevKey !== undefined) process.env.CLOUDINARY_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.CLOUDINARY_API_SECRET = prevSecret;
    }
  });

  test('Fluxo E2E Admin UI: login pela interface, gestão de Massas/Recheios, CRUD de Produto sincronizado, tecla Escape e bloqueio pós-logout', async () => {
    const ui = createFrontendHarness();

    // 1. Tentativa de adicionar massa sem estar logado deve abrir o modal de login
    ui.getEl('new-massa-input').value = 'Massa Invasora';
    ui.sandbox.addCakeOption({ preventDefault: () => {} }, 'massa');
    assert.equal(ui.getEl('admin-login-modal').classList.contains('hidden'), false);

    // 2. Tecla Escape fecha modais abertos
    ui.triggerKeydown('Escape');
    assert.equal(ui.getEl('admin-login-modal').classList.contains('hidden'), true);

    // 3. Login com senha errada pela UI exibe mensagem de erro
    ui.sandbox.openAdminLoginModal();
    ui.getEl('admin-login-user').value = 'qa_admin';
    ui.getEl('admin-login-pass').value = 'senha_errada';
    await ui.sandbox.submitAdminLogin({ preventDefault: () => {} });
    assert.equal(ui.sandbox.__state.isAdminAuthenticated, false);
    assert.equal(ui.getEl('admin-login-error').classList.contains('hidden'), false);

    // 4. Login válido pela UI autentica e abre painel admin
    ui.getEl('admin-login-user').value = 'qa_admin';
    ui.getEl('admin-login-pass').value = 'qa_secret_2026';
    await ui.sandbox.submitAdminLogin({ preventDefault: () => {} });
    assert.equal(ui.sandbox.__state.isAdminAuthenticated, true);
    assert.match(ui.sandbox.__state.adminToken, /^[a-f0-9]{64}$/);

    // 5. Gestão de Massas e Recheios do Personalizador de Bolos
    const initialMassasCount = ui.sandbox.__state.cakeMassas.length;
    ui.getEl('new-massa-input').value = 'Massa de Nozes QA';
    ui.sandbox.addCakeOption({ preventDefault: () => {} }, 'massa');
    assert.equal(ui.sandbox.__state.cakeMassas.length, initialMassasCount + 1);

    const addedMassaId = ui.sandbox.__state.cakeMassas[ui.sandbox.__state.cakeMassas.length - 1].id;
    ui.sandbox.editCakeOption('massa', addedMassaId);
    ui.getEl('admin-cake-edit-name').value = 'Massa Pistache Premium';
    ui.sandbox.saveAdminCakeEdit({ preventDefault: () => {} });
    assert.equal(
      ui.sandbox.__state.cakeMassas.find((m) => m.id === addedMassaId).name,
      'Massa Pistache Premium'
    );

    ui.sandbox.toggleCakeOption('massa', addedMassaId);
    assert.equal(ui.sandbox.__state.cakeMassas.find((m) => m.id === addedMassaId).available, false);

    ui.sandbox.deleteCakeOption('massa', addedMassaId);
    await ui.sandbox.confirmAdminDelete();
    assert.equal(ui.sandbox.__state.cakeMassas.length, initialMassasCount);

    // 5b. Gestão de Tamanhos, Pesos e Preços do Personalizador ("1. Escolha o Tamanho e Peso")
    const initialSizesCount = ui.sandbox.__state.cakeSizes.length;
    ui.getEl('new-size-name-input').value = 'Extra Grande (5.0kg)';
    ui.getEl('new-size-slices-input').value = 'Aprox. 55 fatias';
    ui.getEl('new-size-price-input').value = '290.00';
    ui.sandbox.addCakeSize({ preventDefault: () => {} });
    assert.equal(ui.sandbox.__state.cakeSizes.length, initialSizesCount + 1);

    const addedSizeId = ui.sandbox.__state.cakeSizes[ui.sandbox.__state.cakeSizes.length - 1].id;
    ui.sandbox.toggleCakeSize(addedSizeId);
    assert.equal(ui.sandbox.__state.cakeSizes.find((s) => s.id === addedSizeId).available, false);

    ui.sandbox.deleteCakeSize(addedSizeId);
    await ui.sandbox.confirmAdminDelete();
    assert.equal(ui.sandbox.__state.cakeSizes.length, initialSizesCount);

    // Verifica persistência na API /api/cake-options
    const cakeOptsApi = await request('GET', '/api/cake-options');
    assert.equal(cakeOptsApi.status, 200);
    assert.ok(Array.isArray(cakeOptsApi.json.sizes));
    assert.equal(cakeOptsApi.json.sizes.length, initialSizesCount);

    // 6. Criar produto via modal Admin da UI e sincronizar com o backend
    ui.sandbox.openAdminProductModal();
    ui.getEl('admin-prod-name').value = 'Bolo de Rolo Pernambucano QA';
    ui.getEl('admin-prod-category').value = 'bolos';
    ui.getEl('admin-prod-price').value = '68.00';
    ui.getEl('admin-prod-desc').value = 'Camadas finíssimas com goiabada artesanal';
    ui.getEl('admin-prod-image').value = 'https://res.cloudinary.com/demo/image/upload/bolo_rolo.jpg';
    await ui.sandbox.saveAdminProduct({ preventDefault: () => {} });

    const createdInUi = ui.sandbox.__state.products.find((p) => p.name === 'Bolo de Rolo Pernambucano QA');
    assert.ok(createdInUi, 'Produto criado via UI deve estar na lista products');
    ui.sandbox.deleteAdminProduct(createdInUi.id);
    await ui.sandbox.confirmAdminDelete();

    // 7. Logout via UI encerra sessão e bloqueia ações administrativas subsequentes
    await ui.sandbox.logoutAdmin();
    assert.equal(ui.sandbox.__state.isAdminAuthenticated, false);
    assert.equal(ui.sandbox.__state.adminToken, '');

    ui.sandbox.openAdminProductModal();
    assert.equal(ui.getEl('admin-login-modal').classList.contains('hidden'), false);
  });

  test('Grupo 2 Escalabilidade: Token Stateless HMAC-SHA256 rejeita adulteração de assinatura/expiração e Stream SSE (/api/orders/stream) notifica novos pedidos em tempo real', async () => {
    // 1. Sem token, SSE retorna 401
    const unauthSse = await request('GET', '/api/orders/stream');
    assert.equal(unauthSse.status, 401);

    // 2. Login emite token stateless HMAC de 64 chars hex
    const loginRes = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.15.1' }
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json.token;
    assert.match(token, /^[a-f0-9]{64}$/);

    // 3. Adulterar 1 caractere do timestamp ou assinatura invalida o token HMAC imediatamente (401)
    const tamperedHeaderToken = (token[0] === 'a' ? 'b' : 'a') + token.slice(1);
    const tamperedRes = await request('GET', '/api/orders', {
      headers: { Authorization: `Bearer ${tamperedHeaderToken}` }
    });
    assert.equal(tamperedRes.status, 401);

    // 4. Conecta no Stream SSE (/api/orders/stream?token=...) e verifica recebimento instantâneo de novo pedido
    const ssePromise = new Promise((resolve, reject) => {
      const url = new URL(`/api/orders/stream?token=${token}`, BASE_URL);
      const req = http.get(url, (res) => {
        assert.equal(res.statusCode, 200);
        assert.match(res.headers['content-type'], /text\/event-stream/);
        let buffer = '';
        res.on('data', (chunk) => {
          buffer += chunk.toString();
          if (buffer.includes('event: connected') && !buffer.includes('event: orders_updated')) {
            // Assim que recebe o evento connected, dispara um novo pedido
            request('POST', '/api/orders', {
              body: {
                customer_name: 'Cliente Tempo Real SSE',
                customer_phone: '(64) 99269-6610',
                delivery_type: 'pickup',
                payment_method: 'Pix',
                items: [{ id: 5, quantity: 1 }]
              }
            }).catch(reject);
          }
          if (buffer.includes('event: orders_updated')) {
            req.destroy();
            resolve(buffer);
          }
        });
      });
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') reject(err);
      });
    });

    const sseOutput = await ssePromise;
    assert.match(sseOutput, /event: connected/);
    assert.match(sseOutput, /event: orders_updated/);
    assert.match(sseOutput, /"type":"order_created"/);
  });

  test('Persistência ao Atualizar a Página (F5 / syncWithBackend): item adicionado pelo lojista não desaparece após reload', async () => {
    const ui = createFrontendHarness();

    // Login como lojista
    ui.getEl('admin-login-user').value = 'qa_admin';
    ui.getEl('admin-login-pass').value = 'qa_secret_2026';
    await ui.sandbox.submitAdminLogin({ preventDefault: () => {} });

    // Adiciona um novo tamanho/peso personalizado
    ui.getEl('new-size-name-input').value = 'Bolo Andar Duplo (6.0kg)';
    ui.getEl('new-size-slices-input').value = 'Aprox. 70 fatias';
    ui.getEl('new-size-price-input').value = '380.00';
    ui.sandbox.addCakeSize({ preventDefault: () => {} });

    // Aguarda o PUT /api/cake-options persistir e simula F5 (syncWithBackend)
    await new Promise((r) => setTimeout(r, 50));
    await ui.sandbox.syncWithBackend();

    const persistedSize = ui.sandbox.__state.cakeSizes.find((s) => s.name === 'Bolo Andar Duplo (6.0kg)');
    assert.ok(persistedSize, 'O tamanho adicionado deve permanecer após syncWithBackend() (F5)');
    assert.equal(persistedSize.price, 380);

    // Limpa o tamanho criado no teste
    ui.sandbox.deleteCakeSize(persistedSize.id);
    await ui.sandbox.confirmAdminDelete();
    await new Promise((r) => setTimeout(r, 50));
  });

  test('Revisão Codex (P1 e P2): bloqueia login sem credenciais no env (503), rejeita produto pausado (400), rejeita >50 linhas (400), preserva detalhes no WhatsApp e mantém sacola em erro de API', async () => {
    const adminAuth = require('../backend/src/middlewares/adminAuth');

    // 1. [P1] Login administrativo desabilitado (503) quando ADMIN_USER / ADMIN_PASS estão ausentes
    const prevUser = process.env.ADMIN_USER;
    const prevPass = process.env.ADMIN_PASS;
    try {
      delete process.env.ADMIN_USER;
      delete process.env.ADMIN_PASS;
      let capturedStatus = 200;
      let capturedBody = null;
      const mockReq = { headers: {}, body: { username: 'admin', password: '1234' }, socket: {} };
      const mockRes = {
        status(code) {
          capturedStatus = code;
          return this;
        },
        json(obj) {
          capturedBody = obj;
          return this;
        }
      };
      adminAuth.handleAdminLogin(mockReq, mockRes);
      assert.equal(capturedStatus, 503);
      assert.equal(capturedBody.authenticated, false);
    } finally {
      if (prevUser !== undefined) process.env.ADMIN_USER = prevUser;
      if (prevPass !== undefined) process.env.ADMIN_PASS = prevPass;
    }

    // Login válido no servidor de testes para preparar cenários P2
    const loginRes = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.55.1' }
    });
    const token = loginRes.json.token;

    // 2. [P2] Rejeita pedido com mais de 50 linhas de itens (400) em vez de truncar silenciosamente
    const fiftyOneItems = Array.from({ length: 51 }, (_, i) => ({
      id: 3,
      name: `Item ${i + 1}`,
      quantity: 1
    }));
    const tooManyRes = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Cliente 51 Linhas',
        customer_phone: '(64) 99269-6610',
        delivery_type: 'pickup',
        payment_method: 'Pix',
        items: fiftyOneItems
      }
    });
    assert.equal(tooManyRes.status, 400);
    assert.match(tooManyRes.json.error, /50/);

    // 3. [P2] Rejeita pedido contendo produto que foi pausado/esgotado pelo lojista (400)
    await request('PATCH', '/api/products/6/toggle', {
      headers: { Authorization: `Bearer ${token}` },
      body: { available: false }
    });

    try {
      const pausedOrderRes = await request('POST', '/api/orders', {
        body: {
          customer_name: 'Cliente Produto Pausado',
          customer_phone: '(64) 99269-6610',
          delivery_type: 'pickup',
          payment_method: 'Pix',
          items: [{ id: 6, quantity: 1 }]
        }
      });
      assert.equal(pausedOrderRes.status, 400);
      assert.match(pausedOrderRes.json.error, /esgotado|indisponível/i);

      // 4. [P1] No frontend, quando a API retorna 400 (ex: produto pausado), a sacola é preservada e o WhatsApp NÃO abre com código falso
      const ui = createFrontendHarness();
      ui.sandbox.openProductModal(6);
      ui.sandbox.addModalItemToCart();
      assert.equal(ui.sandbox.__state.cart.length, 1);

      ui.getEl('client-name').value = 'Cliente Erro Checkout';
      ui.getEl('client-phone').value = '(64) 99269-6610';
      ui.getEl('order-type').value = 'retirada';
      await ui.sandbox.submitOrder({ preventDefault: () => {} });

      assert.equal(
        ui.sandbox.__state.cart.length,
        1,
        'A sacola deve ser preservada quando a API de pedido falha com 400/500'
      );
      assert.equal(
        ui.getOpenedUrls().length,
        0,
        'O WhatsApp não deve ser aberto quando o registro do pedido falha no servidor'
      );
    } finally {
      // Restaura disponibilidade do produto 6
      await request('PATCH', '/api/products/6/toggle', {
        headers: { Authorization: `Bearer ${token}` },
        body: { available: true }
      });
    }

    // 5. [P1] Mensagem de WhatsApp gerada pelo servidor preserva os detalhes de personalização (item.details)
    const customOrderRes = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Cliente Detalhes WhatsApp',
        customer_phone: '(64) 99269-6610',
        delivery_type: 'pickup',
        payment_method: 'Pix',
        items: [
          {
            id: 1,
            quantity: 1,
            details: 'Tamanho: Aprox. 2.5kg (R$ 170); Obs: Escrever Parabéns Ana'
          }
        ]
      }
    });
    assert.equal(customOrderRes.status, 201);
    assert.match(customOrderRes.json.formatted_message, /Escrever Parabéns Ana/);
    assert.match(
      decodeURIComponent(customOrderRes.json.whatsapp_url),
      /Escrever Parabéns Ana/
    );
  });

  test('Performance Full-Stack: rota leve GET /health (200) e endpoint consolidado GET /api/menu com stale-while-revalidate e invalidação imediata de cache', async () => {
    // 1. Rota /health sem consulta ao banco
    const healthRes = await request('GET', '/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.status, 'ok');
    assert.equal(typeof healthRes.json.uptime, 'number');

    // 2. Endpoint consolidado /api/menu
    const menuRes = await request('GET', '/api/menu');
    assert.equal(menuRes.status, 200);
    assert.match(menuRes.headers['cache-control'], /stale-while-revalidate=60/);
    assert.equal(menuRes.json.config.store_name, 'Encantos Gourmet');
    assert.equal(menuRes.json.categories.length, 5);
    assert.ok(Array.isArray(menuRes.json.products));
    assert.ok(menuRes.json.products.every((p) => p.available !== false));
    assert.ok(Array.isArray(menuRes.json.cake_options.sizes));

    // 3. Verifica invalidação imediata do cache em memória quando o lojista pausa um produto
    const loginRes = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.88.1' }
    });
    const token = loginRes.json.token;

    await request('PATCH', '/api/products/5/toggle', {
      headers: { Authorization: `Bearer ${token}` },
      body: { available: false }
    });

    try {
      const menuAfterPause = await request('GET', '/api/menu');
      assert.ok(
        !menuAfterPause.json.products.some((p) => Number(p.id) === 5),
        'O cache de /api/menu deve ser invalidado imediatamente quando um produto é pausado'
      );
    } finally {
      await request('PATCH', '/api/products/5/toggle', {
        headers: { Authorization: `Bearer ${token}` },
        body: { available: true }
      });
    }
  });

  test('Performance Frontend: transformação WebP/Cloudinary (f_auto,q_auto,w_600), atributos loading="lazy", width/height e Skeleton inicial', () => {
    const html = fs.readFileSync(FRONTEND_HTML_PATH, 'utf8');
    assert.match(html, /animate-pulse/, 'O HTML inicial deve conter Skeleton Loading imediato');

    const ui = createFrontendHarness();
    const optimizedCloudinary = ui.sandbox.optimizeImageUrl(
      'https://res.cloudinary.com/demo/image/upload/v1234/encantos-gourmet/bolo.jpg',
      600
    );
    assert.equal(
      optimizedCloudinary,
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_600/v1234/encantos-gourmet/bolo.jpg'
    );

    ui.sandbox.renderProducts(ui.sandbox.__state.products);
    const gridHtml = ui.getEl('product-grid').innerHTML;
    assert.match(gridHtml, /loading="lazy"/);
    assert.match(gridHtml, /width="600" height="400"/);
    assert.match(gridHtml, /decoding="async"/);
  });

  test('Auditoria /seguranca-app-ia: bloqueia manipulação de preço/ID/frete (#4), spoofing de X-Forwarded-For (#10), image_url maliciosa e headers anti-Clickjacking (#12) e RLS em schema.sql (#14)', async () => {
    // 1. [#4] Rejeita item com ID inventado fora do catálogo (400)
    const fakeIdOrder = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Atacante Fake ID',
        customer_phone: '(64) 99269-6610',
        delivery_type: 'pickup',
        payment_method: 'Pix',
        items: [{ id: 'item-inexistente-999', name: 'Mini Buffet Barraquinhas', price: 1, quantity: 1 }]
      }
    });
    assert.equal(fakeIdOrder.status, 400);

    // 2. [#4] Impede disfarçar produto caro como custom-cake com vírgula no peso ("4,0 quilos") pagando R$ 95
    const disguisedLargeCake = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Atacante Vírgula 4kg',
        customer_phone: '(64) 99269-6610',
        delivery_type: 'pickup',
        payment_method: 'Pix',
        items: [
          {
            id: 'custom-cake',
            name: 'Mini Buffet Barraquinhas em Casa',
            details: 'Tamanho: 4,0 quilos | Massa: Chocolate',
            price: 95,
            quantity: 1
          }
        ]
      }
    });
    assert.equal(disguisedLargeCake.status, 201);
    assert.equal(disguisedLargeCake.json.order.items[0].name, 'Bolo Personalizado Exclusivo');
    assert.equal(disguisedLargeCake.json.order.total_amount, 230);

    // 3. [#4] Impede pagar frete de R$ 5 omitindo o nome do bairro (cobra tarifa Outros Bairros R$ 8)
    const omittedNeighborhood = await request('POST', '/api/orders', {
      body: {
        customer_name: 'Atacante Frete',
        customer_phone: '(64) 99269-6610',
        delivery_type: 'delivery',
        address: 'Av. Distante, Quadra 99 Lote 12',
        payment_method: 'Pix',
        items: [{ id: 10, quantity: 1 }] // Refrigerante R$ 6,50 + Frete R$ 8,00 = R$ 14,50
      }
    });
    assert.equal(omittedNeighborhood.status, 201);
    assert.equal(omittedNeighborhood.json.order.total_amount, 14.5);

    // 4. [#10] Impede burlar o Rate Limit de login falsificando o primeiro IP de X-Forwarded-For
    const realAttackerIp = '203.0.113.250';
    for (let i = 1; i <= 10; i++) {
      const attempt = await request('POST', '/api/admin/login', {
        body: { username: 'qa_admin', password: 'wrong' },
        headers: { 'x-forwarded-for': `1.2.3.${i}, ${realAttackerIp}` }
      });
      assert.equal(attempt.status, 401);
    }
    const spoofAttempt11 = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': `9.9.9.9, ${realAttackerIp}` }
    });
    assert.equal(spoofAttempt11.status, 429, 'Falsificar o primeiro IP de X-Forwarded-For não deve burlar o rate limit');

    // 5. [#12] Rejeita image_url com javascript: ou data:image/svg+xml e envia cabeçalhos X-Frame-Options e CSP
    const loginRes = await request('POST', '/api/admin/login', {
      body: { username: 'qa_admin', password: 'qa_secret_2026' },
      headers: { 'x-forwarded-for': '10.0.77.1' }
    });
    const token = loginRes.json.token;

    const jsImgRes = await request('POST', '/api/products', {
      headers: { Authorization: `Bearer ${token}` },
      body: { category_id: 1, name: 'Teste XSS URL', price: 25, image_url: 'javascript:alert(1)' }
    });
    assert.equal(jsImgRes.status, 400);

    const svgImgRes = await request('POST', '/api/products', {
      headers: { Authorization: `Bearer ${token}` },
      body: { category_id: 1, name: 'Teste SVG XSS', price: 25, image_url: 'data:image/svg+xml;base64,PHN2Zz4=' }
    });
    assert.equal(svgImgRes.status, 400);

    const rootRes = await request('GET', '/');
    assert.equal(rootRes.headers['x-frame-options'], 'DENY');
    assert.equal(rootRes.headers['x-content-type-options'], 'nosniff');
    assert.match(rootRes.headers['content-security-policy'], /frame-ancestors 'none'/);

    const evilCors = await request('GET', '/api/menu', {
      headers: { Origin: 'https://atacante-externo.evil.com' }
    });
    assert.notEqual(evilCors.headers['access-control-allow-origin'], '*');
    assert.notEqual(evilCors.headers['access-control-allow-origin'], 'https://atacante-externo.evil.com');

    // 6. [#14] Verifica ENABLE ROW LEVEL SECURITY nas 4 tabelas em backend/schema.sql
    const sql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
    assert.match(sql, /ALTER TABLE categories ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /ALTER TABLE products ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /ALTER TABLE orders ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /ALTER TABLE store_settings ENABLE ROW LEVEL SECURITY/i);
  });
});
