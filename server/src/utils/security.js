import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedSecret = null;

function getAuthSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim()) {
    return process.env.AUTH_SECRET.trim();
  }
  if (cachedSecret) return cachedSecret;

  const baseDir = process.env.STORE_FILE
    ? path.dirname(path.resolve(process.env.STORE_FILE))
    : path.join(__dirname, '../../data');
  const secretPath = path.join(baseDir, '.auth-secret');

  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSecret = existing;
        return cachedSecret;
      }
    }
    if (!fs.existsSync(baseDir)) {
      fs.mkdirSync(baseDir, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(32).toString('hex');
    return cachedSecret;
  }
}

export function isPasswordHashed(stored) {
  return typeof stored === 'string' && /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/i.test(stored);
}

export function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain ?? ''), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain, stored) {
  if (!stored || plain === undefined || plain === null) return false;
  const candidate = String(plain);

  if (isPasswordHashed(stored)) {
    const [, salt, expectedHex] = stored.split('$');
    const derived = crypto.scryptSync(candidate, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  // Constant-time comparison for legacy unhashed strings before migration
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(String(stored)).digest();
  return crypto.timingSafeEqual(a, b);
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf-8');
}

export function signAuthToken(user, expiresInSeconds = 7 * 24 * 60 * 60) {
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'TTG' }));
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = toBase64Url(
    JSON.stringify({
      sub: user._id,
      role: user.role || 'customer',
      name: user.name || '',
      iat: nowSec,
      exp: nowSec + expiresInSeconds
    })
  );
  const body = `${header}.${payload}`;
  const sig = toBase64Url(crypto.createHmac('sha256', getAuthSecret()).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const body = `${header}.${payload}`;
  const expectedSig = toBase64Url(crypto.createHmac('sha256', getAuthSecret()).update(body).digest());

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(fromBase64Url(payload));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded.sub || typeof decoded.exp !== 'number' || decoded.exp <= nowSec) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const raw = req.headers?.authorization || '';
  if (!raw || typeof raw !== 'string') return '';
  if (/^Bearer\s+/i.test(raw)) {
    return raw.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

export function attachAuth(req, _res, next) {
  const token = extractBearerToken(req);
  req.auth = token ? verifyAuthToken(token) : null;
  next();
}

export function requireAuth(req, res, next) {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
    });
  }
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      message: 'Vui lòng đăng nhập Quản lý để thực hiện thao tác này.'
    });
  }
  if (req.auth.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Bạn không có quyền Quản trị (Admin) cho thao tác này.'
    });
  }
  next();
}

export function requireAdminOrQueryToken(req, res, next) {
  if (!req.auth) {
    const qToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    if (qToken) {
      const parsed = verifyAuthToken(qToken);
      if (parsed) req.auth = parsed;
    }
  }
  return requireAdmin(req, res, next);
}

export function safeTokenEquals(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function isPrivateOrTailscaleHost(rawHost) {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host === '::1') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^[a-z0-9-]+\.local$/i.test(host)) return true;
  return false;
}

export function isLoopbackAddress(rawAddr) {
  const addr = String(rawAddr || '').trim().replace(/^::ffff:/, '');
  return addr === '127.0.0.1' || addr === '::1' || addr === 'localhost';
}

export function isFunnelRequest(headers = {}) {
  return Boolean(headers['tailscale-funnel-request']);
}

export function requireDeviceOrAdmin(getDeviceKeyFn = () => '') {
  return (req, res, next) => {
    if (req.auth?.role === 'admin') {
      return next();
    }

    const configuredKey = String(process.env.DEVICE_API_KEY || getDeviceKeyFn() || '').trim();
    const providedKey = String(req.headers['x-device-key'] || '').trim();
    const fromFunnel = isFunnelRequest(req.headers);
    const remoteIp = req.socket?.remoteAddress || '';

    if (configuredKey) {
      if (providedKey && safeTokenEquals(providedKey, configuredKey)) {
        return next();
      }
      if (!fromFunnel && isLoopbackAddress(remoteIp)) {
        return next();
      }
      return res.status(401).json({
        success: false,
        ok: false,
        message: 'Thiếu hoặc sai X-Device-Key cho thiết bị phần cứng.'
      });
    }

    if (fromFunnel) {
      return res.status(401).json({
        success: false,
        ok: false,
        message: 'Endpoint phần cứng bị chặn truy cập công khai qua Internet (cần X-Device-Key hoặc quyền Quản lý).'
      });
    }

    return next();
  };
}

export function getSafeSettings(settings = {}, isAdmin = false) {
  const s = settings || {};
  const safe = {
    bank_id: s.bank_id,
    bank_account: s.bank_account,
    account_name: s.account_name,
    store_name: s.store_name,
    address: s.address,
    demo_mode_enabled: Boolean(s.demo_mode_enabled)
  };
  if (isAdmin) {
    safe.sepay_token = s.sepay_token || '';
    safe.device_api_key = s.device_api_key || '';
  }
  return safe;
}

export function sanitizePublicCart(cart) {
  if (!cart || typeof cart !== 'object') return cart;
  const { phone_number, rfid_card_id, ...safeCart } = cart;
  return safeCart;
}

export function isAllowedCorsOrigin(origin) {
  if (!origin) return true; // Same-origin, curl, ESP32, server-to-server
  const raw = String(origin).trim();
  const extra = String(process.env.CORS_ORIGINS || process.env.FRONTEND_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra.includes(raw) || extra.includes('*')) return true;

  if (/^(capacitor|ionic):\/\/localhost$/i.test(raw)) return true;

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrTailscaleHost(host)) return true;
    if (host.endsWith('.ts.net')) return true;
    return false;
  } catch {
    return false;
  }
}

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 15,
  message = 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.',
  keyPrefix = 'rl'
} = {}) {
  const buckets = new Map();
  const pruneInterval = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of buckets.entries()) {
      if (now > entry.resetAt) buckets.delete(k);
    }
  }, Math.min(windowMs, 5 * 60 * 1000));
  if (typeof pruneInterval.unref === 'function') pruneInterval.unref();

  return (req, res, next) => {
    const forceTest = req.headers['x-test-rate-limit'] === '1';
    if (process.env.NO_AUTO_START === '1' && !forceTest) {
      return next();
    }

    const fwd = req.headers['x-forwarded-for'];
    const clientIp = (Array.isArray(fwd) ? fwd[0] : String(fwd || req.socket?.remoteAddress || 'unknown'))
      .split(',')[0]
      .trim();
    const key = `${keyPrefix}:${clientIp}`;
    const now = Date.now();
    const effectiveMax = forceTest && req.headers['x-test-rate-max']
      ? Math.max(1, Number(req.headers['x-test-rate-max']) || max)
      : max;

    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > effectiveMax) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        success: false,
        message
      });
    }

    return next();
  };
}
