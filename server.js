import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  CODE_REGEX,
  CLIENT_ID_REGEX,
  MAX_BULK_URLS,
  RESERVED_CODES,
  isBotUserAgent,
  detectDeviceType,
  isSafeHttpUrl,
  normalizeUrl,
  normalizeTags,
  extractReferrerHost,
  resolveReferrerKey,
  getDateKey,
} from './shared/linkRules.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Simple fixed-window in-memory rate limiter (per IP + bucket)
export function createRateLimiter({ windowMs, max, message }) {
  const rateBuckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const ip = (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
    const key = `${req.baseUrl || ''}${req.path}:${ip}`;
    let bucket = rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message || `Bạn thao tác quá nhanh, vui lòng thử lại sau ${retryAfterSec} giây.`,
      });
    }
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    return next();
  };
}

const createLinkLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Bạn tạo quá nhiều đường dẫn trong 1 phút. Vui lòng chờ giây lát rồi thử lại.',
});

const bulkLinkLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 8,
  message: 'Bạn tạo hàng loạt quá nhanh. Vui lòng chờ giây lát rồi thử lại.',
});

const checkAliasLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Bạn kiểm tra tên rút gọn quá nhanh. Vui lòng thử lại sau ít giây.',
});

const updateLinkLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Bạn cập nhật quá nhanh. Vui lòng thử lại sau ít giây.',
});

const unlockLinkLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Bạn thử mật khẩu quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại.',
});

const SHORT_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateShortCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SHORT_ALPHABET[bytes[i] % SHORT_ALPHABET.length];
  }
  return out;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== 'string' || typeof salt !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  try {
    const actual = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHash, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function getClientId(req) {
  const raw = req.headers['x-client-id'];
  if (typeof raw === 'string' && CLIENT_ID_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return null;
}

function toTimestampMs(val) {
  if (!val) return null;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function sanitizeNumberMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[k] = v;
    }
  }
  return out;
}

function serializeLink(docId, data) {
  // Never expose passwordHash or passwordSalt to clients
  return {
    id: docId,
    code: String(data.code || docId),
    originalUrl: String(data.originalUrl || ''),
    title: typeof data.title === 'string' ? data.title : '',
    tags: Array.isArray(data.tags) ? data.tags.slice(0, 5) : [],
    isActive: data.isActive !== false,
    permanent: data.permanent !== false,
    hasPassword: Boolean(data.hasPassword && data.passwordHash),
    clickCount: typeof data.clickCount === 'number' ? data.clickCount : 0,
    dailyClicks: sanitizeNumberMap(data.dailyClicks),
    referrerCounts: sanitizeNumberMap(data.referrerCounts),
    deviceCounts: sanitizeNumberMap(data.deviceCounts),
    createdAt: toTimestampMs(data.createdAt),
    updatedAt: toTimestampMs(data.updatedAt),
    lastClickedAt: toTimestampMs(data.lastClickedAt),
  };
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderStatusPage({ status, title, message, code }) {
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — LinkGo</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
    }
    .card {
      max-width: 440px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      padding: 36px 28px;
      text-align: center;
      box-shadow: 0 10px 30px -15px rgba(15, 23, 42, 0.08);
    }
    .badge {
      display: inline-block;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      background: #eef2ff;
      color: #4f46e5;
      margin-bottom: 16px;
    }
    h1 { font-size: 22px; font-weight: 700; margin-bottom: 10px; }
    p { font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 24px; }
    .code {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, monospace;
      background: #f1f5f9;
      color: #334155;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 14px;
    }
    a.btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: #4f46e5;
      color: #ffffff;
      text-decoration: none;
      font-weight: 600;
      font-size: 14px;
      padding: 12px 22px;
      border-radius: 12px;
      transition: background 0.15s ease;
    }
    a.btn:hover { background: #4338ca; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">HTTP ${escapeHtml(status)}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${message}${code ? `<br /><span class="code">/${escapeHtml(code)}</span>` : ''}</p>
    <a class="btn" href="/">Về trang chủ LinkGo</a>
  </div>
</body>
</html>`;
}

function renderPreviewPage({ code, data }) {
  const isLocked = Boolean(data.hasPassword && data.passwordHash);
  const isActive = data.isActive !== false;
  const tags = Array.isArray(data.tags) ? data.tags.slice(0, 5) : [];
  let hostLabel = '';
  if (!isLocked) {
    try {
      hostLabel = new URL(data.originalUrl).hostname;
    } catch {
      hostLabel = '';
    }
  }

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Xem trước /${escapeHtml(code)} — LinkGo</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
    }
    .card {
      max-width: 480px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 22px;
      padding: 32px 26px;
      box-shadow: 0 12px 32px -16px rgba(15, 23, 42, 0.12);
    }
    .badge {
      display: inline-block;
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: ${isActive ? '#ecfdf5' : '#fffbeb'};
      color: ${isActive ? '#047857' : '#b45309'};
      margin-bottom: 12px;
    }
    h1 { font-size: 20px; font-weight: 800; margin-bottom: 6px; }
    .code {
      font-family: ui-monospace, SFMono-Regular, monospace;
      color: #4f46e5;
      font-weight: 700;
      font-size: 15px;
      margin-bottom: 16px;
      display: block;
    }
    .box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 14px;
      margin-bottom: 18px;
      word-break: break-all;
    }
    .box .label { font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px; }
    .box .url { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 13px; color: #0f172a; }
    .box .host { font-size: 12px; color: #4f46e5; margin-top: 6px; font-weight: 600; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 18px; }
    .tag { font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 8px; background: #eef2ff; color: #4338ca; }
    .actions { display: flex; gap: 10px; }
    a.btn {
      flex: 1;
      text-align: center;
      text-decoration: none;
      font-weight: 700;
      font-size: 14px;
      padding: 12px 16px;
      border-radius: 12px;
    }
    a.primary { background: #4f46e5; color: #fff; }
    a.primary:hover { background: #4338ca; }
    a.secondary { background: #f1f5f9; color: #334155; }
    a.secondary:hover { background: #e2e8f0; }
    .note { margin-top: 14px; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${isActive ? 'Đang hoạt động • Lưu trữ trọn đời' : 'Liên kết đang tạm dừng'}</div>
    <h1>${escapeHtml(data.title || 'Xem trước liên kết đích')}</h1>
    <span class="code">/${escapeHtml(code)}</span>

    <div class="box">
      <div class="label">Đích đến</div>
      ${
        isLocked
          ? '<div class="url">🔒 Liên kết này được bảo vệ bằng mật khẩu. Địa chỉ đích được ẩn cho tới khi bạn nhập đúng mật khẩu.</div>'
          : `<div class="url">${escapeHtml(data.originalUrl)}</div>${hostLabel ? `<div class="host">Tên miền: ${escapeHtml(hostLabel)}</div>` : ''}`
      }
    </div>

    ${
      tags.length > 0
        ? `<div class="tags">${tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}</div>`
        : ''
    }

    <div class="actions">
      <a class="btn secondary" href="/">Về LinkGo</a>
      ${isActive ? `<a class="btn primary" href="/r/${escapeHtml(encodeURIComponent(code))}" rel="noopener noreferrer">${isLocked ? 'Nhập mật khẩu' : 'Tiếp tục mở'}</a>` : ''}
    </div>
    <p class="note">Trang xem trước an toàn này không cộng vào lượt nhấn thống kê.</p>
  </div>
</body>
</html>`;
}

function renderPasswordPage({ code, title, errorMessage }) {
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Liên kết được bảo vệ — LinkGo</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
    }
    .card {
      max-width: 420px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      padding: 36px 28px;
      box-shadow: 0 10px 30px -15px rgba(15, 23, 42, 0.08);
    }
    .icon {
      width: 48px;
      height: 48px;
      margin: 0 auto 14px;
      border-radius: 14px;
      background: #eef2ff;
      color: #4f46e5;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 22px;
    }
    h1 { font-size: 20px; font-weight: 700; text-align: center; margin-bottom: 6px; }
    .sub { font-size: 13px; color: #64748b; text-align: center; margin-bottom: 20px; }
    .code {
      font-family: ui-monospace, SFMono-Regular, monospace;
      background: #f1f5f9;
      padding: 2px 7px;
      border-radius: 6px;
      color: #4f46e5;
      font-weight: 600;
    }
    input {
      width: 100%;
      padding: 12px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      font-size: 14px;
      outline: none;
      margin-bottom: 12px;
    }
    input:focus { border-color: #4f46e5; box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12); }
    button {
      width: 100%;
      background: #4f46e5;
      color: #ffffff;
      border: none;
      padding: 12px 18px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }
    button:hover { background: #4338ca; }
    .err {
      background: #fff1f2;
      color: #be123c;
      border: 1px solid #fecdd3;
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 13px;
      margin-bottom: 14px;
      text-align: center;
    }
    .back { display: block; text-align: center; margin-top: 16px; font-size: 12px; color: #64748b; text-decoration: none; }
    .back:hover { color: #4f46e5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">🔒</div>
    <h1>Liên kết có mật khẩu</h1>
    <p class="sub">${title ? `${escapeHtml(title)}<br />` : ''}<span class="code">/${escapeHtml(code)}</span></p>
    ${errorMessage ? `<div class="err">${escapeHtml(errorMessage)}</div>` : ''}
    <form method="POST" action="/r/${escapeHtml(encodeURIComponent(code))}">
      <input type="password" name="password" placeholder="Nhập mật khẩu để truy cập..." required autofocus maxlength="128" />
      <button type="submit">Mở liên kết</button>
    </form>
    <a class="back" href="/">Về trang chủ LinkGo</a>
  </div>
</body>
</html>`;
}

async function createSingleLinkRecord({ ownerId, originalUrl, desiredAlias, title, tags, password, isActive = true }) {
  const normalized = normalizeUrl(originalUrl);
  if (!normalized) {
    return { error: 'Đường dẫn web công khai không hợp lệ.', status: 400 };
  }

  const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 120) : '';
  const cleanTags = normalizeTags(tags);
  const cleanAlias = typeof desiredAlias === 'string' ? desiredAlias.trim() : '';

  if (cleanAlias) {
    if (!CODE_REGEX.test(cleanAlias)) {
      return { error: 'Tên rút gọn tùy chỉnh gồm 3–40 ký tự (chữ, số, dấu - hoặc _).', status: 400 };
    }
    if (RESERVED_CODES.has(cleanAlias.toLowerCase())) {
      return { error: 'Tên rút gọn này được hệ thống sử dụng, vui lòng chọn tên khác.', status: 409 };
    }
  }

  const nowMs = Date.now();
  const baseDoc = {
    originalUrl: normalized,
    ownerId,
    isActive: Boolean(isActive),
    permanent: true,
    tags: cleanTags,
    clickCount: 0,
    dailyClicks: {},
    referrerCounts: {},
    deviceCounts: {},
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (cleanTitle) {
    baseDoc.title = cleanTitle;
  }

  let hasPassword = false;
  if (typeof password === 'string' && password.length > 0) {
    if (password.length > 128) {
      return { error: 'Mật khẩu tối đa 128 ký tự.', status: 400 };
    }
    const { salt, hash } = hashPassword(password);
    baseDoc.hasPassword = true;
    baseDoc.passwordSalt = salt;
    baseDoc.passwordHash = hash;
    hasPassword = true;
  }

  let finalCode = cleanAlias;
  if (finalCode) {
    try {
      await db.collection('links').doc(finalCode).create({
        ...baseDoc,
        code: finalCode,
      });
    } catch (err) {
      if (err?.code === 6 || String(err?.message || '').includes('ALREADY_EXISTS')) {
        return { error: 'Tên rút gọn này đã có người sử dụng, vui lòng chọn tên khác.', status: 409 };
      }
      throw err;
    }
  } else {
    let created = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = generateShortCode(attempt < 3 ? 6 : 7);
      if (RESERVED_CODES.has(candidate.toLowerCase())) continue;
      try {
        await db.collection('links').doc(candidate).create({
          ...baseDoc,
          code: candidate,
        });
        finalCode = candidate;
        created = true;
        break;
      } catch (err) {
        if (err?.code === 6 || String(err?.message || '').includes('ALREADY_EXISTS')) {
          continue;
        }
        throw err;
      }
    }
    if (!created) {
      return { error: 'Không thể tạo mã rút gọn lúc này, vui lòng thử lại.', status: 503 };
    }
  }

  return {
    link: {
      id: finalCode,
      code: finalCode,
      originalUrl: normalized,
      title: cleanTitle,
      tags: cleanTags,
      isActive: Boolean(isActive),
      permanent: true,
      hasPassword,
      clickCount: 0,
      dailyClicks: {},
      referrerCounts: {},
      deviceCounts: {},
      createdAt: nowMs,
      updatedAt: nowMs,
      lastClickedAt: null,
    },
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/links/check', checkAliasLimiter, async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  if (!CODE_REGEX.test(code)) {
    return res.status(400).json({
      available: false,
      reason: 'invalid_format',
      message: 'Đường dẫn tùy chỉnh gồm 3–40 ký tự (chữ, số, dấu - hoặc _).',
    });
  }
  if (RESERVED_CODES.has(code.toLowerCase())) {
    return res.json({
      available: false,
      reason: 'reserved',
      message: 'Tên rút gọn này được hệ thống sử dụng, vui lòng chọn tên khác.',
    });
  }
  try {
    const snap = await db.collection('links').doc(code).get();
    return res.json({
      available: !snap.exists,
      reason: snap.exists ? 'taken' : 'available',
      message: snap.exists ? 'Tên rút gọn này đã có người sử dụng.' : 'Có thể sử dụng!',
    });
  } catch (err) {
    console.error('Error checking alias availability:', err);
    return res.status(500).json({
      available: false,
      reason: 'server_error',
      message: 'Không thể kiểm tra lúc này, vui lòng thử lại.',
    });
  }
});

// List links with true Firestore cursor pagination using composite index (ownerId ASC, createdAt DESC)
app.get('/api/links', async (req, res) => {
  const clientId = getClientId(req);
  if (!clientId) {
    return res.json({ links: [], total: 0, nextCursor: null, hasMore: false });
  }
  const limitRaw = Number(req.query.limit);
  const cursorRaw = Number(req.query.cursor);
  const pageLimit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 200) : 50;
  const cursorMs = Number.isFinite(cursorRaw) && cursorRaw > 0 ? cursorRaw : null;
  const ownerId = `guest:${clientId}`;

  try {
    const baseQuery = db
      .collection('links')
      .where('ownerId', '==', ownerId)
      .orderBy('createdAt', 'desc');

    let countPromise = null;
    try {
      countPromise = db.collection('links').where('ownerId', '==', ownerId).count().get();
    } catch {
      countPromise = null;
    }

    let pageQuery = baseQuery.limit(pageLimit + 1);
    if (cursorMs) {
      pageQuery = baseQuery.startAfter(Timestamp.fromMillis(cursorMs)).limit(pageLimit + 1);
    }

    const snap = await pageQuery.get();
    const docs = snap.docs;
    const hasMore = docs.length > pageLimit;
    const pageDocs = hasMore ? docs.slice(0, pageLimit) : docs;
    const links = pageDocs.map((d) => serializeLink(d.id, d.data() || {}));
    const nextCursor = hasMore && links.length > 0 ? links[links.length - 1].createdAt : null;

    let total = links.length;
    if (countPromise) {
      try {
        const countSnap = await countPromise;
        total = countSnap.data().count;
      } catch {
        total = links.length + (hasMore ? 1 : 0);
      }
    }

    return res.json({ links, total, nextCursor, hasMore });
  } catch (err) {
    console.error('Error listing links with cursor:', err);
    return res.status(500).json({ error: 'Không thể tải danh sách đường dẫn.' });
  }
});

// Create a single shortened link without requiring sign-in
app.post('/api/links', createLinkLimiter, async (req, res) => {
  const clientId = getClientId(req);
  if (!clientId) {
    return res.status(400).json({ error: 'Thiếu mã định danh trình duyệt, vui lòng tải lại trang.' });
  }

  try {
    const result = await createSingleLinkRecord({
      ownerId: `guest:${clientId}`,
      originalUrl: req.body?.originalUrl,
      desiredAlias: req.body?.code,
      title: req.body?.title,
      tags: req.body?.tags,
      password: req.body?.password,
      isActive: true,
    });
    if (result.error) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    return res.status(201).json({ link: result.link });
  } catch (err) {
    console.error('Error creating link:', err);
    return res.status(500).json({ error: 'Không thể tạo đường dẫn lúc này, vui lòng thử lại.' });
  }
});

// Bulk create / JSON import (up to 20 items per request)
app.post('/api/links/bulk', bulkLinkLimiter, async (req, res) => {
  const clientId = getClientId(req);
  if (!clientId) {
    return res.status(400).json({ error: 'Thiếu mã định danh trình duyệt, vui lòng tải lại trang.' });
  }

  const rawItems = Array.isArray(req.body?.items)
    ? req.body.items
    : Array.isArray(req.body?.urls)
      ? req.body.urls.map((u) => ({ originalUrl: u, tags: req.body?.tags }))
      : [];

  if (rawItems.length === 0) {
    return res.status(400).json({ error: 'Vui lòng nhập ít nhất 1 đường dẫn hợp lệ.' });
  }

  const ownerId = `guest:${clientId}`;
  const batch = rawItems.slice(0, MAX_BULK_URLS);
  const created = [];
  const skipped = [];

  for (const item of batch) {
    try {
      const result = await createSingleLinkRecord({
        ownerId,
        originalUrl: item?.originalUrl,
        desiredAlias: item?.code,
        title: item?.title,
        tags: item?.tags ?? req.body?.tags,
        password: item?.password,
        isActive: item?.isActive !== false,
      });
      if (result.error) {
        skipped.push({ originalUrl: String(item?.originalUrl || ''), reason: result.error });
      } else {
        created.push(result.link);
      }
    } catch (err) {
      console.error('Bulk item failed:', err);
      skipped.push({ originalUrl: String(item?.originalUrl || ''), reason: 'Lỗi máy chủ' });
    }
  }

  return res.status(201).json({ created, skipped });
});

// Update a link owned by this browser client
app.patch('/api/links/:code', updateLinkLimiter, async (req, res) => {
  const clientId = getClientId(req);
  const code = typeof req.params.code === 'string' ? req.params.code.trim() : '';
  if (!clientId) {
    return res.status(401).json({ error: 'Không có quyền chỉnh sửa đường dẫn này.' });
  }
  if (!CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Mã đường dẫn không hợp lệ.' });
  }

  try {
    const ref = db.collection('links').doc(code);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Không tìm thấy đường dẫn.' });
    }
    const existing = snap.data() || {};
    if (existing.ownerId !== `guest:${clientId}`) {
      return res.status(403).json({ error: 'Bạn không có quyền chỉnh sửa đường dẫn này.' });
    }

    const updates = { updatedAt: FieldValue.serverTimestamp() };
    if (req.body?.originalUrl !== undefined) {
      const normalized = normalizeUrl(req.body.originalUrl);
      if (!normalized) {
        return res.status(400).json({
          error: 'Vui lòng nhập đường dẫn web công khai hợp lệ (bắt đầu bằng http:// hoặc https://).',
        });
      }
      updates.originalUrl = normalized;
    }
    if (req.body?.title !== undefined) {
      const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
      if (title.length > 120) {
        return res.status(400).json({ error: 'Ghi chú / tiêu đề tối đa 120 ký tự.' });
      }
      updates.title = title;
    }
    if (req.body?.tags !== undefined) {
      updates.tags = normalizeTags(req.body.tags);
    }
    if (req.body?.isActive !== undefined) {
      updates.isActive = Boolean(req.body.isActive);
    }
    if (req.body?.removePassword === true) {
      updates.hasPassword = false;
      updates.passwordHash = FieldValue.delete();
      updates.passwordSalt = FieldValue.delete();
    } else if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
      if (req.body.password.length > 128) {
        return res.status(400).json({ error: 'Mật khẩu tối đa 128 ký tự.' });
      }
      const { salt, hash } = hashPassword(req.body.password);
      updates.hasPassword = true;
      updates.passwordSalt = salt;
      updates.passwordHash = hash;
    }

    await ref.update(updates);
    const updatedSnap = await ref.get();
    return res.json({ link: serializeLink(code, updatedSnap.data() || {}) });
  } catch (err) {
    console.error('Error updating link:', err);
    return res.status(500).json({ error: 'Không thể cập nhật đường dẫn.' });
  }
});

// Hard deletion is disabled because shortened links are stored permanently
app.delete('/api/links/:code', async (_req, res) => {
  return res.status(403).json({
    error: 'Liên kết rút gọn được lưu trữ trọn đời và không thể xóa. Bạn có thể tạm dừng chuyển hướng hoặc cập nhật đường dẫn đích.',
  });
});

async function recordRedirectClick(req, ref, data) {
  const userAgent = req.get('user-agent') || '';
  if (isBotUserAgent(userAgent)) {
    return;
  }
  const dayKey = getDateKey();
  const rawRefHost = extractReferrerHost(req.get('referer'));
  const refKey = resolveReferrerKey(rawRefHost, data.referrerCounts || {});
  const deviceKey = detectDeviceType(userAgent);

  try {
    await ref.set(
      {
        clickCount: FieldValue.increment(1),
        lastClickedAt: FieldValue.serverTimestamp(),
        dailyClicks: {
          [dayKey]: FieldValue.increment(1),
        },
        referrerCounts: {
          [refKey]: FieldValue.increment(1),
        },
        deviceCounts: {
          [deviceKey]: FieldValue.increment(1),
        },
      },
      { merge: true }
    );
  } catch (updateErr) {
    console.error('Failed to increment click stats for', ref.id, updateErr);
  }
}

async function handlePreview(req, res, rawCode) {
  const code = rawCode.trim();
  if (!CODE_REGEX.test(code) || RESERVED_CODES.has(code.toLowerCase())) {
    return res.status(404).send(
      renderStatusPage({
        status: 404,
        title: 'Không tìm thấy liên kết',
        message: 'Đường dẫn rút gọn không hợp lệ hoặc không tồn tại.',
        code,
      })
    );
  }
  try {
    const snap = await db.collection('links').doc(code).get();
    if (!snap.exists) {
      return res.status(404).send(
        renderStatusPage({
          status: 404,
          title: 'Không tìm thấy liên kết',
          message: 'Liên kết này không tồn tại.',
          code,
        })
      );
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(renderPreviewPage({ code, data: snap.data() || {} }));
  } catch (err) {
    console.error('Preview error for', code, err);
    return res.status(500).send(
      renderStatusPage({
        status: 500,
        title: 'Đã xảy ra lỗi',
        message: 'Hệ thống đang bận, vui lòng thử lại sau ít phút.',
        code,
      })
    );
  }
}

async function handleRedirect(req, res) {
  const raw = typeof req.params.code === 'string' ? req.params.code.trim() : '';
  if (raw.endsWith('+')) {
    return handlePreview(req, res, raw.slice(0, -1));
  }
  const code = raw;
  if (!CODE_REGEX.test(code) || RESERVED_CODES.has(code.toLowerCase())) {
    return res.status(404).send(
      renderStatusPage({
        status: 404,
        title: 'Không tìm thấy liên kết',
        message: 'Đường dẫn rút gọn không hợp lệ hoặc không tồn tại.',
        code,
      })
    );
  }

  try {
    const ref = db.collection('links').doc(code);
    const snap = await ref.get();

    if (!snap.exists) {
      return res.status(404).send(
        renderStatusPage({
          status: 404,
          title: 'Không tìm thấy liên kết',
          message: 'Liên kết này có thể đã được nhập sai hoặc chưa từng được tạo.',
          code,
        })
      );
    }

    const data = snap.data() || {};
    if (data.isActive === false) {
      return res.status(410).send(
        renderStatusPage({
          status: 410,
          title: 'Liên kết đang tạm dừng',
          message: 'Chủ sở hữu đã tạm ngừng chuyển hướng cho đường dẫn này.',
          code,
        })
      );
    }

    if (!isSafeHttpUrl(data.originalUrl)) {
      return res.status(400).send(
        renderStatusPage({
          status: 400,
          title: 'Liên kết đích không hợp lệ',
          message: 'Không thể chuyển hướng tới địa chỉ không an toàn.',
          code,
        })
      );
    }

    if (data.hasPassword && data.passwordHash && data.passwordSalt) {
      return res.status(200).send(
        renderPasswordPage({
          code,
          title: data.title || '',
          errorMessage: '',
        })
      );
    }

    await recordRedirectClick(req, ref, data);
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, data.originalUrl);
  } catch (err) {
    console.error('Redirect error for', code, err);
    return res.status(500).send(
      renderStatusPage({
        status: 500,
        title: 'Đã xảy ra lỗi',
        message: 'Hệ thống đang bận, vui lòng thử truy cập lại sau ít phút.',
        code,
      })
    );
  }
}

async function handleUnlockRedirect(req, res) {
  const code = typeof req.params.code === 'string' ? req.params.code.trim() : '';
  const submittedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!CODE_REGEX.test(code) || RESERVED_CODES.has(code.toLowerCase())) {
    return res.status(404).send(
      renderStatusPage({
        status: 404,
        title: 'Không tìm thấy liên kết',
        message: 'Đường dẫn rút gọn không hợp lệ hoặc không tồn tại.',
        code,
      })
    );
  }

  try {
    const ref = db.collection('links').doc(code);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).send(
        renderStatusPage({
          status: 404,
          title: 'Không tìm thấy liên kết',
          message: 'Liên kết này không tồn tại.',
          code,
        })
      );
    }

    const data = snap.data() || {};
    if (data.isActive === false) {
      return res.status(410).send(
        renderStatusPage({
          status: 410,
          title: 'Liên kết đang tạm dừng',
          message: 'Chủ sở hữu đã tạm ngừng chuyển hướng cho đường dẫn này.',
          code,
        })
      );
    }

    if (data.hasPassword && data.passwordHash && data.passwordSalt) {
      if (!verifyPassword(submittedPassword, data.passwordSalt, data.passwordHash)) {
        return res.status(401).send(
          renderPasswordPage({
            code,
            title: data.title || '',
            errorMessage: 'Mật khẩu không chính xác. Vui lòng thử lại.',
          })
        );
      }
    }

    if (!isSafeHttpUrl(data.originalUrl)) {
      return res.status(400).send(
        renderStatusPage({
          status: 400,
          title: 'Liên kết đích không hợp lệ',
          message: 'Không thể chuyển hướng tới địa chỉ không an toàn.',
          code,
        })
      );
    }

    await recordRedirectClick(req, ref, data);
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, data.originalUrl);
  } catch (err) {
    console.error('Unlock error for', code, err);
    return res.status(500).send(
      renderStatusPage({
        status: 500,
        title: 'Đã xảy ra lỗi',
        message: 'Hệ thống đang bận, vui lòng thử truy cập lại sau ít phút.',
        code,
      })
    );
  }
}

app.get('/r/:code', handleRedirect);
app.post('/r/:code', unlockLinkLimiter, handleUnlockRedirect);

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, { index: false }));

app.get('/', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.get('/:code', (req, res, next) => {
  const { code } = req.params;
  const cleanBase = code.endsWith('+') ? code.slice(0, -1) : code;
  if (!cleanBase || cleanBase.includes('.') || RESERVED_CODES.has(cleanBase.toLowerCase())) {
    return next();
  }
  return handleRedirect(req, res);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Không tìm thấy API.' });
});

app.use((_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
  app.listen(port, host, () => {
    console.log(`LinkGo server listening at http://localhost:${port}`);
  });
}
