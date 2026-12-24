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
