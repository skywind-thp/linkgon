export const CODE_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;

export const RESERVED_CODES = new Set([
  'api',
  'assets',
  'favicon',
  'robots',
  'sitemap',
  'login',
  'signin',
  'signup',
  'auth',
  'admin',
  'dashboard',
  'settings',
  'about',
  'privacy',
  'terms',
  'health',
  'index',
  'static',
  'public',
]);

const CLIENT_ID_KEY = 'linkgo_client_id';

export function getOrCreateClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,80}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(CLIENT_ID_KEY, id);
    return id;
  } catch {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      if (parsed.hostname !== 'localhost') {
        return null;
      }
    }
    const result = parsed.toString();
    if (result.length > 2048) return null;
    return result;
  } catch {
    return null;
  }
}

export function buildShortUrl(code: string): string {
  return `${window.location.origin}/${code}`;
}

export function formatRelativeTimeVi(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return 'Vừa xong';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 45) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} ngày trước`;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(ms));
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
