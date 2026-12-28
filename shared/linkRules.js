export const CODE_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;
export const CLIENT_ID_REGEX = /^[a-zA-Z0-9_-]{12,80}$/;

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

/**
 * Blocks localhost, private RFC1918 IPv4 ranges, link-local, metadata,
 * and internal hostnames so shortened links point only to public web URLs.
 */
export function isPrivateOrLocalHost(hostname) {
  if (typeof hostname !== 'string') return true;
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }

  // IPv6 private/link-local prefixes (fc00::/7, fe80::/10, mapped IPv4)
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  // IPv4 literal checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  return false;
}

export function isSafeHttpUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return false;
  }
  if (/\s/.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return false;
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeUrl(raw) {
  if (typeof raw !== 'string') return null;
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
      return null;
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return null;
    }
    const result = parsed.toString();
    if (result.length > 2048 || /\s/.test(result)) return null;
    return result;
  } catch {
    return null;
  }
}

export function extractReferrerHost(refererHeader) {
  if (typeof refererHeader !== 'string' || !refererHeader.trim()) {
    return 'Trực tiếp';
  }
  try {
    const host = new URL(refererHeader).hostname.toLowerCase().replace(/^www\./, '');
    return host ? host.slice(0, 80) : 'Trực tiếp';
  } catch {
    return 'Trực tiếp';
  }
}

export function getDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizeCodeKeyForField(host) {
  // Firestore map keys cannot contain dots safely in dot-notation update(),
  // so replace '.' with '_dot_' or use merge. Here we use nested object set() with merge.
  return String(host || 'Trực tiếp').slice(0, 80);
}
