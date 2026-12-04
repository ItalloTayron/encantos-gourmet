const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function readEnvOrSecret(key) {
  if (process.env[key] && String(process.env[key]).trim()) {
    return String(process.env[key]).trim();
  }
  const secretPaths = [
    `/etc/secrets/${key}`,
    path.join(process.cwd(), key),
    path.join(__dirname, '..', '..', '..', key)
  ];
  for (const p of secretPaths) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const val = fs.readFileSync(p, 'utf8').trim();
        if (val) return val;
      }
    } catch (e) {}
  }
  return '';
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const MAX_LOGIN_ATTEMPTS = 10;
const GLOBAL_LOCK_WINDOW_MS = 5 * 60 * 1000; // 5 minutos
const MAX_GLOBAL_FAILED_LOGINS = 50;

const revokedAdminTokens = new Map(); // token -> expiresAt
const loginAttempts = new Map(); // ip -> { count, resetAt }
let globalFailedLogins = { count: 0, resetAt: 0 };
const UNCONFIGURED_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
const RUNTIME_HMAC_SALT = crypto.randomBytes(32).toString('hex');

// Limpeza periódica de tokens revogados e rate-limits expirados (evita vazamento de memória)
setInterval(() => {
  const now = Date.now();
  for (const [token, expiresAt] of revokedAdminTokens.entries()) {
    if (now > expiresAt) revokedAdminTokens.delete(token);
  }
  for (const [ip, entry] of loginAttempts.entries()) {
    if (now > entry.resetAt) loginAttempts.delete(ip);
  }
}, RATE_LIMIT_WINDOW_MS).unref();

function safeCompare(a, b) {
  const bufA = crypto.createHash('sha256').update(String(a)).digest();
  const bufB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

function isTrustedProxyAddress(addr) {
  if (!addr) return Boolean(process.env.RENDER);
  const clean = String(addr).replace(/^::ffff:/i, '').trim();
  if (clean === '127.0.0.1' || clean === '::1') return true;
  if (/^10\./.test(clean) || /^192\.168\./.test(clean) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) {
    return true;
  }
  return Boolean(process.env.RENDER);
}

/**
 * Extrai o IP real do cliente evitando spoofing do primeiro valor de X-Forwarded-For.
 * Em proxies reversos confiáveis (Render / loopback), o proxy anexa o IP real ao FINAL da lista.
 */
function getClientIp(req) {
  const socketIp = req.socket?.remoteAddress || '';
  const forwarded = req.headers?.['x-forwarded-for'];
  if (forwarded && isTrustedProxyAddress(socketIp)) {
    const parts = String(forwarded)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }
  return socketIp || 'unknown';
}

function isRateLimited(ip) {
  const now = Date.now();
  if (now <= globalFailedLogins.resetAt && globalFailedLogins.count >= MAX_GLOBAL_FAILED_LOGINS) {
    return true;
  }
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_LOGIN_ATTEMPTS;
}

function getAdminCredentials() {
  return {
    user: readEnvOrSecret('ADMIN_USER').toLowerCase(),
    pass: readEnvOrSecret('ADMIN_PASS')
  };
}

function areAdminCredentialsConfigured() {
  const creds = getAdminCredentials();
  return Boolean(creds.user && creds.pass);
}

function getHmacSecret() {
  const configuredSecret = readEnvOrSecret('SESSION_SECRET');
  if (configuredSecret) {
    return configuredSecret;
  }
  if (!areAdminCredentialsConfigured()) {
    return UNCONFIGURED_FALLBACK_SECRET;
  }
  const creds = getAdminCredentials();
  // Inclui salt CSPRNG de 256 bits para impedir força bruta offline da senha a partir do token
  return `encantos-hmac-v2:${RUNTIME_HMAC_SALT}:${creds.user}:${creds.pass}`;
}

/**
 * Gera um token stateless de 64 caracteres hexadecimais:
 * [12 chars hex: expiresAt (ms)][4 chars hex: nonce][48 chars hex: assinatura HMAC-SHA256]
 */
function issueAdminToken(ttlMs = SESSION_TTL_MS) {
  const expiresAt = Date.now() + ttlMs;
  const expiresHex = expiresAt.toString(16).padStart(12, '0');
  const nonceHex = crypto.randomBytes(2).toString('hex');
  const headerHex = expiresHex + nonceHex;
  const sigHex = crypto
    .createHmac('sha256', getHmacSecret())
    .update(headerHex)
    .digest('hex')
    .slice(0, 48);
  return headerHex + sigHex;
}

function extractAdminToken(req) {
  const authHeader = req.headers['authorization'] || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (bearerToken) return bearerToken;
  if (req.query && req.query.token) return String(req.query.token).trim();
  return '';
}

function verifyAdminToken(token) {
  if (!areAdminCredentialsConfigured()) return false;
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

function handleAdminLogin(req, res) {
  if (!areAdminCredentialsConfigured()) {
    return res.status(503).json({
      authenticated: false,
      error: 'Login administrativo desabilitado. Configure ADMIN_USER e ADMIN_PASS nas variáveis de ambiente do servidor.'
    });
  }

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

  const now = Date.now();
  if (now > globalFailedLogins.resetAt) {
    globalFailedLogins = { count: 1, resetAt: now + GLOBAL_LOCK_WINDOW_MS };
  } else {
    globalFailedLogins.count += 1;
  }

  return res.status(401).json({
    authenticated: false,
    error: 'Usuário ou senha incorretos. Acesso restrito ao lojista.'
  });
}

function handleAdminLogout(req, res) {
  const token = extractAdminToken(req);
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    const expiresAt = parseInt(token.slice(0, 12), 16) || Date.now() + SESSION_TTL_MS;
    revokedAdminTokens.set(token, expiresAt);
  }
  return res.json({ success: true });
}

module.exports = {
  isAuthorizedAdmin,
  handleAdminLogin,
  handleAdminLogout,
  issueAdminToken,
  verifyAdminToken,
  getClientIp
};
