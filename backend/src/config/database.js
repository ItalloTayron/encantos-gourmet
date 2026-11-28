const fs = require('fs');
const path = require('path');

const envPath = path.join(__dirname, '..', '..', '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

let Pool = null;
try {
  Pool = require('pg').Pool;
} catch (e) {}

const LOCAL_DB_PATH = path.join(__dirname, '..', '..', 'data', 'local-db.json');
const SCHEMA_SQL_PATH = path.join(__dirname, '..', '..', 'schema.sql');

const INITIAL_DATA = {
  categories: [
    { id: 1, name: 'Bolos & Tortas', slug: 'bolos' },
    { id: 2, name: 'Salgados & Assados', slug: 'salgados' },
    { id: 3, name: 'Doces Finos', slug: 'doces' },
    { id: 4, name: 'Kits Festa & Buffet', slug: 'kits' },
    { id: 5, name: 'Bebidas', slug: 'bebidas' }
  ],
  products: [
    {
      id: 1,
      category_id: 1,
      name: 'Bolo Trufado de Chocolate Belga',
      description: 'Massa de chocolate úmida, recheado com trufa de chocolate belga 50% e cobertura de ganache brilhante.',
      price: 110.00,
      image_url: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Tamanho', choices: ['Aprox. 1.5kg (R$ 110)', 'Aprox. 2.5kg (R$ 170)'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 2,
      category_id: 1,
      name: 'Bolo Ninho com Morangos Frescos',
      description: 'Deliciosa massa branca leve, recheado generosamente com creme Ninho trufado e morangos selecionados.',
      price: 120.00,
      image_url: 'https://images.unsplash.com/photo-1535141192574-5d4897c13136?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Tamanho', choices: ['Aprox. 1.5kg (R$ 120)', 'Aprox. 2.5kg (R$ 185)'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 3,
      category_id: 2,
      name: 'Coxinha Gourmet de Frango com Cream Cheese (10 unid)',
      description: 'Massa crocante artesanal, recheada com peito de frango desfiado temperado e cream cheese cremoso.',
      price: 45.00,
      image_url: 'https://images.unsplash.com/photo-1541529086526-db283c563270?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 4,
      category_id: 2,
      name: 'Kit Salgados Variados para Festa (50 unid)',
      description: 'Mix crocante contendo coxinhas, quibes, bolinhas de queijo e risoles artesanais fresquinhos.',
      price: 85.00,
      image_url: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Preparo', choices: ['Fritos e Prontos para Consumo', 'Congelados para Fritar'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 5,
      category_id: 3,
      name: 'Caixa Doces Finos de Casamento / Festa (12 unid)',
      description: 'Seleção sofisticada de brigadeiros gourmet, camafeus de nozes e cajuzinhos requintados.',
      price: 55.00,
      image_url: 'https://images.unsplash.com/photo-1587314168485-3236d6710814?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 6,
      category_id: 3,
      name: 'Brigadeiros Belgas Tradicionais (Caixa com 8)',
      description: 'Feitos com chocolate belga Callebaut e confeitos nobres selecionados à mão.',
      price: 32.00,
      image_url: 'https://images.unsplash.com/photo-1548875476-c1882087e38f?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 7,
      category_id: 4,
      name: 'Kit Festa Essencial Encantos (Bolo 1.5kg + 50 Salgados + 20 Doces)',
      description: 'O combo perfeito para pequenas comemorações e aniversários em família.',
      price: 210.00,
      image_url: 'https://images.unsplash.com/photo-1565958011703-44f9829ba187?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Sabor do Bolo', choices: ['Chocolate Belga', 'Ninho com Morango', 'Doce de Leite com Nozes'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 8,
      category_id: 4,
      name: 'Mini Buffet Barraquinhas em Casa (Porção para 10 pessoas)',
      description: 'Inclui mini churros, minihambúrgueres artesanais e pipoca gourmet para encantar seus convidados.',
      price: 350.00,
      image_url: 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 9,
      category_id: 5,
      name: 'Suco Natural da Fruta 500ml',
      description: 'Suco natural fresquinho feito na hora (Laranja, Maracujá, Acerola ou Morango com Leite).',
      price: 12.00,
      image_url: 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Sabor', choices: ['Laranja Natural', 'Maracujá', 'Acerola', 'Morango'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 10,
      category_id: 5,
      name: 'Refrigerante Lata 350ml',
      description: 'Bebida gelada em lata 350ml (Coca-Cola, Coca-Cola Zero, Guaraná Antarctica ou Fanta).',
      price: 6.50,
      image_url: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Opção', choices: ['Coca-Cola Original', 'Coca-Cola Sem Açúcar', 'Guaraná Antarctica', 'Fanta Laranja'] }],
      available: true,
      created_at: new Date().toISOString()
    }
  ],
  orders: [
    {
      id: 1041,
      customer_name: 'Ana Beatriz Souza',
      customer_phone: '(64) 98412-3456',
      delivery_type: 'delivery',
      address: 'Rua Coronel Brasil, 89 - Centro',
      payment_method: 'Pix',
      total_amount: 125.00,
      status: 'Em Produção',
      items: [{ name: 'Bolo Ninho com Morangos Frescos', quantity: 1, price: 120 }],
      created_at: new Date().toISOString()
    }
  ],
  cake_options: {
    updated_at: 0,
    sizes: [
      { id: 1, name: 'Pequeno (1.5kg)', slices: 'Aprox. 12 fatias', price: 95.00, available: true },
      { id: 2, name: 'Médio (2.5kg)', slices: 'Aprox. 25 fatias', price: 150.00, available: true },
      { id: 3, name: 'Grande (4.0kg)', slices: 'Aprox. 40 fatias', price: 230.00, available: true }
    ],
    massas: [
      { id: 1, name: 'Massa Pão de Ló Branco Amanteigado', available: true },
      { id: 2, name: 'Massa de Chocolate Belga 50%', available: true },
      { id: 3, name: 'Massa Red Velvet', available: true },
      { id: 4, name: 'Massa Chiffon de Baunilha', available: true }
    ],
    recheios: [
      { id: 1, name: 'Ninho Trufado com Morangos', available: true },
      { id: 2, name: 'Brigadeiro Gourmet Belga', available: true },
      { id: 3, name: 'Doce de Leite com Nozes Artesanais', available: true },
      { id: 4, name: 'Dois Amores (Preto e Branco)', available: true }
    ]
  }
};

let pool = null;
let usePostgres = false;
let localDbCache = null;
let localDbMtimeMs = 0;

function ensureLocalDb() {
  const dir = path.dirname(LOCAL_DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(LOCAL_DB_PATH)) {
    const raw = JSON.stringify(INITIAL_DATA, null, 2);
    fs.writeFileSync(LOCAL_DB_PATH, raw, 'utf8');
    localDbCache = JSON.parse(raw);
    localDbMtimeMs = fs.statSync(LOCAL_DB_PATH).mtimeMs;
  }
}

function readLocalDb() {
  ensureLocalDb();
  const stat = fs.statSync(LOCAL_DB_PATH);
  if (localDbCache && stat.mtimeMs === localDbMtimeMs) {
    return localDbCache;
  }
  const raw = fs.readFileSync(LOCAL_DB_PATH, 'utf8');
  localDbCache = JSON.parse(raw);
  localDbMtimeMs = stat.mtimeMs;
  return localDbCache;
}

function writeLocalDb(data) {
  ensureLocalDb();
  localDbCache = data;
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(data), 'utf8');
  try {
    localDbMtimeMs = fs.statSync(LOCAL_DB_PATH).mtimeMs;
  } catch (e) {}
}

async function initDatabase() {
  if (Pool && process.env.DATABASE_URL) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const candidatePool = new Pool({
          connectionString: process.env.DATABASE_URL,
          connectionTimeoutMillis: 10000,
          idleTimeoutMillis: 30000,
          max: 15
        });
        await candidatePool.query('SELECT 1');
        pool = candidatePool;
        usePostgres = true;

        if (fs.existsSync(SCHEMA_SQL_PATH)) {
          const schemaSql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
          await pool.query(schemaSql);
        }
        console.log('✅ Conectado ao PostgreSQL com sucesso (schema e índices verificados).');
        return;
      } catch (err) {
        if (attempt === 2) {
          console.warn(
            `⚠️ PostgreSQL indisponível após ${attempt} tentativas (${err.message || 'sem conexão'}). Ativando Fallback Local persistente em data/local-db.json.`
          );
        } else {
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    }
  } else {
    console.log('ℹ️ Usando banco local persistente (data/local-db.json).');
  }

  usePostgres = false;
  ensureLocalDb();
}

function getStorageMode() {
  return usePostgres ? 'postgresql' : 'local-json-fallback';
}

async function getCategories() {
  if (usePostgres) {
    const { rows } = await pool.query('SELECT * FROM categories ORDER BY id ASC');
    return rows;
  }
  const db = readLocalDb();
  return db.categories;
}

async function getProducts({ includeUnavailable = false, categorySlug = null } = {}) {
  if (usePostgres) {
    const params = [];
    const conditions = [];

    if (!includeUnavailable) {
      conditions.push('p.available = TRUE');
    }
    if (categorySlug) {
      params.push(categorySlug);
      conditions.push(`c.slug = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const query = `
      SELECT
        p.id,
        p.category_id,
        c.name AS category_name,
        c.slug AS category_slug,
        p.name,
        p.description,
        CAST(p.price AS FLOAT) AS price,
        p.image_url,
        p.available,
        p.created_at
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      ${whereClause}
      ORDER BY p.category_id ASC, p.id ASC
    `;
    const { rows } = await pool.query(query, params);
    return rows;
  }

  const db = readLocalDb();
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));

  return db.products
    .filter((p) => {
      if (!includeUnavailable && !p.available) return false;
      if (categorySlug) {
        const cat = categoryMap.get(Number(p.category_id));
        if (!cat || cat.slug !== categorySlug) return false;
      }
      return true;
    })
    .map((p) => {
      const cat = categoryMap.get(Number(p.category_id));
      return {
        ...p,
        price: Number(p.price),
        category_name: cat ? cat.name : 'Bolos & Tortas',
        category_slug: cat ? cat.slug : 'bolos'
      };
    });
}

async function createProduct({ category_id, name, description, price, image_url, available = true, options = [] }) {
  if (usePostgres) {
    const { rows } = await pool.query(
      `INSERT INTO products (category_id, name, description, price, image_url, available)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, category_id, name, description, CAST(price AS FLOAT) AS price, image_url, available, created_at`,
      [Number(category_id), name, description || '', Number(price), image_url || '', Boolean(available)]
    );
    return rows[0];
  }

  const db = readLocalDb();
  const nextId = db.products.length > 0 ? Math.max(...db.products.map((p) => p.id)) + 1 : 1;
  const newProduct = {
    id: nextId,
    category_id: Number(category_id),
    name,
    description: description || '',
    price: Number(price),
    image_url: image_url || '',
    options: Array.isArray(options) ? options : [],
    available: Boolean(available),
    created_at: new Date().toISOString()
  };
  db.products.push(newProduct);
  writeLocalDb(db);
  return newProduct;
}

async function updateProduct(id, { category_id, name, description, price, image_url, available }) {
  const productId = Number(id);
  if (usePostgres) {
    const { rows } = await pool.query(
      `UPDATE products
       SET category_id = COALESCE($1, category_id),
           name = COALESCE($2, name),
           description = COALESCE($3, description),
           price = COALESCE($4, price),
           image_url = COALESCE($5, image_url),
           available = COALESCE($6, available)
       WHERE id = $7
       RETURNING id, category_id, name, description, CAST(price AS FLOAT) AS price, image_url, available, created_at`,
      [
        category_id !== undefined ? Number(category_id) : null,
        name !== undefined ? name : null,
        description !== undefined ? description : null,
        price !== undefined ? Number(price) : null,
        image_url !== undefined ? image_url : null,
        available !== undefined ? Boolean(available) : null,
        productId
      ]
    );
    return rows[0] || null;
  }

  const db = readLocalDb();
  const idx = db.products.findIndex((p) => p.id === productId);
  if (idx === -1) return null;

  const current = db.products[idx];
  const updated = {
    ...current,
    category_id: category_id !== undefined ? Number(category_id) : current.category_id,
    name: name !== undefined ? name : current.name,
    description: description !== undefined ? description : current.description,
    price: price !== undefined ? Number(price) : current.price,
    image_url: image_url !== undefined ? image_url : current.image_url,
    available: available !== undefined ? Boolean(available) : current.available
  };
  db.products[idx] = updated;
  writeLocalDb(db);
  return updated;
}

async function deleteProduct(id) {
  const productId = Number(id);
  if (usePostgres) {
    const { rowCount } = await pool.query('DELETE FROM products WHERE id = $1', [productId]);
    return rowCount > 0;
  }

  const db = readLocalDb();
  const initialLength = db.products.length;
  db.products = db.products.filter((p) => p.id !== productId);
  if (db.products.length === initialLength) return false;
  writeLocalDb(db);
  return true;
}

async function createOrder({
  customer_name,
  customer_phone,
  delivery_type,
  address,
  payment_method,
  total_amount,
  items
}) {
  if (usePostgres) {
    const { rows } = await pool.query(
      `INSERT INTO orders (customer_name, customer_phone, delivery_type, address, payment_method, total_amount, status, items)
       VALUES ($1, $2, $3, $4, $5, $6, 'Pedido Recebido', $7::jsonb)
       RETURNING id, customer_name, customer_phone, delivery_type, address, payment_method, CAST(total_amount AS FLOAT) AS total_amount, COALESCE(status, 'Pedido Recebido') AS status, items, created_at`,
      [
        customer_name,
        customer_phone,
        delivery_type,
        address || '',
        payment_method,
        Number(total_amount),
        JSON.stringify(items)
      ]
    );
    return rows[0];
  }

  const db = readLocalDb();
  const nextId = db.orders.length > 0 ? Math.max(...db.orders.map((o) => Number(o.id) || 1040)) + 1 : 1041;
  const newOrder = {
    id: nextId,
    customer_name,
    customer_phone,
    delivery_type,
    address: address || '',
    payment_method,
    total_amount: Number(total_amount),
    status: 'Pedido Recebido',
    items,
    created_at: new Date().toISOString()
  };
  db.orders.unshift(newOrder);
  writeLocalDb(db);
  return newOrder;
}

async function getOrders() {
  if (usePostgres) {
    const { rows } = await pool.query(
      `SELECT id, customer_name, customer_phone, delivery_type, address, payment_method, CAST(total_amount AS FLOAT) AS total_amount, COALESCE(status, 'Pedido Recebido') AS status, items, created_at
       FROM orders
       ORDER BY created_at DESC
       LIMIT 100`
    );
    return rows;
  }

  const db = readLocalDb();
  return db.orders.slice(0, 100);
}

async function updateOrderStatus(id, status) {
  const orderId = Number(id);
  if (usePostgres) {
    const { rows } = await pool.query(
      `UPDATE orders
       SET status = $1
       WHERE id = $2
       RETURNING id, customer_name, customer_phone, delivery_type, address, payment_method, CAST(total_amount AS FLOAT) AS total_amount, status, items, created_at`,
      [String(status), orderId]
    );
    return rows[0] || null;
  }

  const db = readLocalDb();
  const idx = db.orders.findIndex((o) => Number(o.id) === orderId || String(o.id) === String(id));
  if (idx === -1) return null;
  db.orders[idx].status = String(status);
  writeLocalDb(db);
  return db.orders[idx];
}

async function getCakeOptions() {
  if (usePostgres) {
    try {
      const { rows } = await pool.query(`SELECT value FROM store_settings WHERE key = 'cake_options' LIMIT 1`);
      if (rows.length > 0 && rows[0].value) {
        return rows[0].value;
      }
    } catch (e) {}
  }
  const db = readLocalDb();
  return db.cake_options || INITIAL_DATA.cake_options;
}

async function updateCakeOptions({ sizes, massas, recheios, updated_at }) {
  const current = await getCakeOptions();
  const nextOptions = {
    updated_at: Number(updated_at) || Date.now(),
    sizes: Array.isArray(sizes) ? sizes : current.sizes,
    massas: Array.isArray(massas) ? massas : current.massas,
    recheios: Array.isArray(recheios) ? recheios : current.recheios
  };

  if (usePostgres) {
    try {
      await pool.query(
        `INSERT INTO store_settings (key, value, updated_at)
         VALUES ('cake_options', $1::jsonb, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify(nextOptions)]
      );
      return nextOptions;
    } catch (e) {}
  }

  const db = readLocalDb();
  db.cake_options = nextOptions;
  writeLocalDb(db);
  return db.cake_options;
}

module.exports = {
  initDatabase,
  getStorageMode,
  getCategories,
  getProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  createOrder,
  getOrders,
  updateOrderStatus,
  getCakeOptions,
  updateCakeOptions
};
