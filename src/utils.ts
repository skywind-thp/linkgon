export {
  CODE_REGEX,
  CLIENT_ID_REGEX,
  MAX_BULK_URLS,
  MAX_TAGS,
  VN_TIMEZONE,
  RESERVED_CODES,
  isBotUserAgent,
  detectDeviceType,
  isPrivateOrLocalHost,
  isSafeHttpUrl,
  normalizeUrl,
  appendUtmParams,
  normalizeTags,
  parseBulkUrls,
  extractReferrerHost,
  resolveReferrerKey,
  getDateKey,
} from '../shared/linkRules.js';

import { CLIENT_ID_KEY_FALLBACK } from './utilsConstants';
import { CLIENT_ID_REGEX } from '../shared/linkRules.js';

export const THEME_KEY = 'linkgo_theme';

export function getOrCreateClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY_FALLBACK);
    if (existing && CLIENT_ID_REGEX.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(CLIENT_ID_KEY_FALLBACK, id);
    return id;
  } catch {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export function setStoredClientId(newId: string): boolean {
  const trimmed = newId.trim();
  if (!CLIENT_ID_REGEX.test(trimmed)) return false;
  try {
    window.localStorage.setItem(CLIENT_ID_KEY_FALLBACK, trimmed);
    return true;
  } catch {
    return false;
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
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(ms));
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
