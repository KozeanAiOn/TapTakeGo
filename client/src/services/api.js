import { io } from 'socket.io-client';

export const DEFAULT_REMOTE_SERVER = 'https://taptakego.tail9f43b5.ts.net';
const SERVER_STORAGE_KEY = 'ttg_server_url';
const TOKEN_STORAGE_KEY = 'ttg_token';

export function getAuthToken() {
  if (typeof window === 'undefined') return '';
  return (
    sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
    localStorage.getItem(TOKEN_STORAGE_KEY) ||
    ''
  );
}

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.navigator?.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)')?.matches === true
  );
}

export function setAuthToken(token) {
  if (typeof window === 'undefined') return;
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    if (isNativeApp() || isStandalonePwa()) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
  try {
    if (socket) {
      socket.auth = { token: token || '' };
      if (socket.connected) {
        socket.disconnect().connect();
      }
    }
  } catch {
    // ignore before socket init
  }
}

export function buildAuthenticatedUrl(endpoint) {
  const baseUrl = resolveApiUrl(endpoint);
  const token = getAuthToken();
  if (!token) return baseUrl;
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}token=${encodeURIComponent(token)}`;
}

export function isNativeApp() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:'
  );
}

export function normalizeServerUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export function getServerUrl() {
  if (typeof window === 'undefined') return '';
  const saved = normalizeServerUrl(localStorage.getItem(SERVER_STORAGE_KEY) || '');
  if (saved) return saved;
  return isNativeApp() ? DEFAULT_REMOTE_SERVER : '';
}

export function setServerUrl(raw) {
  const clean = normalizeServerUrl(raw);
  if (clean) {
    localStorage.setItem(SERVER_STORAGE_KEY, clean);
  } else {
    localStorage.removeItem(SERVER_STORAGE_KEY);
  }
  return getServerUrl();
}

export function resolveApiUrl(endpoint) {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  const base = getServerUrl();
  if (endpoint.startsWith('/api')) {
    return `${base}${endpoint}`;
  }
  const suffix = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${base}/api${suffix}`;
}

// Dynamic socket URL: uses configured Server URL in APK, or current host on Web
const configuredBase = getServerUrl();
const SOCKET_URL =
  configuredBase ||
  (window.location.port === '5173'
    ? `${window.location.protocol}//${window.location.hostname}:5000`
    : window.location.origin);

export const socket = io(SOCKET_URL, {
  transports: ['websocket', 'polling'],
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  auth: { token: getAuthToken() }
});

export async function apiFetch(endpoint, options = {}) {
  const url = resolveApiUrl(endpoint);
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const response = await fetch(url, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const isAuthEndpoint = /\/auth\/(login|register)\b/i.test(String(endpoint || ''));
    if (response.status === 401 && token && !isAuthEndpoint && typeof window !== 'undefined') {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem('ttg_user');
      localStorage.removeItem('ttg_user');
      window.dispatchEvent(
        new CustomEvent('ttg:auth-expired', {
          detail: {
            message:
              data.message ||
              'Phiên đăng nhập đã hết hạn hoặc không còn hợp lệ. Vui lòng đăng nhập lại.'
          }
        })
      );
    }
    throw new Error(data.message || data.error || `Lỗi yêu cầu: ${response.status}`);
  }
  return data;
}

export const PRODUCT_PLACEHOLDER_IMAGE = '/product-placeholder.svg';

export function resolveImageUrl(src) {
  if (!src || typeof src !== 'string') return PRODUCT_PLACEHOLDER_IMAGE;
  const trimmed = src.trim();
  if (!trimmed) return PRODUCT_PLACEHOLDER_IMAGE;
  if (/^(https?:\/\/|data:image\/|blob:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/api/')) return resolveApiUrl(trimmed);
  if (trimmed.startsWith('/')) {
    const base = getServerUrl();
    return base ? `${base}${trimmed}` : trimmed;
  }
  return trimmed;
}

export function getStaticVietQrUrl(settings) {
  const bankId = settings?.bank_id || 'MB';
  const bankAccount = settings?.bank_account || '090123456789';
  const accountName = encodeURIComponent(settings?.account_name || 'TAP TAKE GO STORE');
  return `https://img.vietqr.io/image/${bankId}-${bankAccount}-qr_only.png?accountName=${accountName}`;
}

export function formatVND(amount) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount || 0);
}
