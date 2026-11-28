const crypto = require('crypto');

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const MAX_LOGIN_ATTEMPTS = 10;

const revokedAdminTokens = new Map(); // token -> expiresAt
const loginAttempts = new Map(); // ip -> { count, resetAt }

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

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip) {
  const now = Date.now();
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
  verifyAdminToken
};
