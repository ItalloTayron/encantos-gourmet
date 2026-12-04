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
const INITIAL_DATA = require('./initialData');

let pool = null;
let usePostgres = false;
let localDbCache = null;
let localDbMtimeMs = 0;

// Cache em memória do catálogo público (invalidado imediatamente quando o lojista edita produtos/opções)
const CATALOG_CACHE_TTL_MS = 30 * 1000;
let catalogMemCache = {
  categories: null,
  publicProducts: null,
  allProducts: null,
  cakeOptions: null,
  expiresAt: 0
};

function invalidateCatalogCache() {
  catalogMemCache = {
    categories: null,
    publicProducts: null,
    allProducts: null,
    cakeOptions: null,
    expiresAt: 0
  };
}

function isCatalogCacheValid() {
  return Date.now() < catalogMemCache.expiresAt;
}

function touchCatalogCache() {
  if (!isCatalogCacheValid()) {
    catalogMemCache.expiresAt = Date.now() + CATALOG_CACHE_TTL_MS;
  }
}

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
    invalidateCatalogCache();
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
  invalidateCatalogCache();
  return localDbCache;
}

function writeLocalDb(data) {
  ensureLocalDb();
  localDbCache = data;
  invalidateCatalogCache();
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
  if (!usePostgres) readLocalDb();
  if (isCatalogCacheValid() && catalogMemCache.categories) {
    return catalogMemCache.categories;
  }
  if (usePostgres) {
    const { rows } = await pool.query('SELECT id, name, slug FROM categories ORDER BY id ASC');
    touchCatalogCache();
    catalogMemCache.categories = rows;
    return rows;
  }
  const db = readLocalDb();
  touchCatalogCache();
  catalogMemCache.categories = db.categories;
  return db.categories;
}

async function getProducts({ includeUnavailable = false, categorySlug = null, limit = null, offset = 0 } = {}) {
  if (!usePostgres) readLocalDb();
  const parsedLimit =
    limit !== null && limit !== undefined && limit !== ''
      ? Math.min(200, Math.max(1, Math.floor(Number(limit) || 50)))
      : null;
  const parsedOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const isDefaultUnpaginated = !categorySlug && parsedLimit === null && parsedOffset === 0;

  if (isDefaultUnpaginated && isCatalogCacheValid()) {
    if (!includeUnavailable && catalogMemCache.publicProducts) {
      return catalogMemCache.publicProducts;
    }
    if (includeUnavailable && catalogMemCache.allProducts) {
      return catalogMemCache.allProducts;
    }
  }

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
    let paginationClause = '';
    if (parsedLimit !== null) {
      params.push(parsedLimit);
      paginationClause += ` LIMIT $${params.length}`;
    }
    if (parsedOffset > 0) {
      params.push(parsedOffset);
      paginationClause += ` OFFSET $${params.length}`;
    }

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
        p.available
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      ${whereClause}
      ORDER BY p.category_id ASC, p.id ASC${paginationClause}
    `;
    const { rows } = await pool.query(query, params);
    if (isDefaultUnpaginated) {
      touchCatalogCache();
      if (includeUnavailable) catalogMemCache.allProducts = rows;
      else catalogMemCache.publicProducts = rows;
    }
    return rows;
  }

  const db = readLocalDb();
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));

  const result = db.products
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
        id: p.id,
        category_id: p.category_id,
        name: p.name,
        description: p.description || '',
        price: Number(p.price),
        image_url: p.image_url || '',
        options: p.options || [],
        available: p.available !== false,
        category_name: cat ? cat.name : 'Bolos & Tortas',
        category_slug: cat ? cat.slug : 'bolos'
      };
    });

  if (isDefaultUnpaginated) {
    touchCatalogCache();
    if (includeUnavailable) catalogMemCache.allProducts = result;
    else catalogMemCache.publicProducts = result;
  }

  if (parsedLimit !== null || parsedOffset > 0) {
    return result.slice(parsedOffset, parsedLimit !== null ? parsedOffset + parsedLimit : undefined);
  }
  return result;
}

async function createProduct({ category_id, name, description, price, image_url, available = true, options = [] }) {
  invalidateCatalogCache();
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
  invalidateCatalogCache();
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
  invalidateCatalogCache();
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

async function getOrders({ limit = 100, offset = 0 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(Number(limit) || 100)));
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));

  if (usePostgres) {
    const { rows } = await pool.query(
      `SELECT id, customer_name, customer_phone, delivery_type, address, payment_method, CAST(total_amount AS FLOAT) AS total_amount, COALESCE(status, 'Pedido Recebido') AS status, items, created_at
       FROM orders
       ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [safeLimit, safeOffset]
    );
    return rows;
  }

  const db = readLocalDb();
  return db.orders.slice(safeOffset, safeOffset + safeLimit);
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
  if (!usePostgres) readLocalDb();
  if (isCatalogCacheValid() && catalogMemCache.cakeOptions) {
    return catalogMemCache.cakeOptions;
  }
  if (usePostgres) {
    try {
      const { rows } = await pool.query(`SELECT value FROM store_settings WHERE key = 'cake_options' LIMIT 1`);
      if (rows.length > 0 && rows[0].value) {
        touchCatalogCache();
        catalogMemCache.cakeOptions = rows[0].value;
        return rows[0].value;
      }
    } catch (e) {}
  }
  const db = readLocalDb();
  const opts = db.cake_options || INITIAL_DATA.cake_options;
  touchCatalogCache();
  catalogMemCache.cakeOptions = opts;
  return opts;
}

async function updateCakeOptions({ sizes, massas, recheios, updated_at }) {
  const current = await getCakeOptions();
  invalidateCatalogCache();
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
