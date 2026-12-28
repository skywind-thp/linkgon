import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  CODE_REGEX,
  CLIENT_ID_REGEX,
  RESERVED_CODES,
  isSafeHttpUrl,
  normalizeUrl,
  extractReferrerHost,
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

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Simple fixed-window in-memory rate limiter (per IP + bucket)
const rateBuckets = new Map();
export function createRateLimiter({ windowMs, max, message }) {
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
    // Occasional cleanup to keep memory bounded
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

const SHORT_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateShortCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SHORT_ALPHABET[bytes[i] % SHORT_ALPHABET.length];
  }
  return out;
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
  return {
    id: docId,
    code: String(data.code || docId),
    originalUrl: String(data.originalUrl || ''),
    title: typeof data.title === 'string' ? data.title : '',
    isActive: data.isActive !== false,
    permanent: data.permanent !== false,
    clickCount: typeof data.clickCount === 'number' ? data.clickCount : 0,
    dailyClicks: sanitizeNumberMap(data.dailyClicks),
    referrerCounts: sanitizeNumberMap(data.referrerCounts),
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

// List links created by this browser client (no login required) with pagination support
app.get('/api/links', async (req, res) => {
  const clientId = getClientId(req);
  if (!clientId) {
    return res.json({ links: [], total: 0, hasMore: false });
  }
  const limitRaw = Number(req.query.limit);
  const offsetRaw = Number(req.query.offset);
  const pageLimit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 500) : 200;
  const pageOffset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? Math.floor(offsetRaw) : 0;

  try {
    const snap = await db
      .collection('links')
      .where('ownerId', '==', `guest:${clientId}`)
      .get();
    const allLinks = snap.docs
      .map((d) => serializeLink(d.id, d.data() || {}))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const sliced = allLinks.slice(pageOffset, pageOffset + pageLimit);
    return res.json({
      links: sliced,
      total: allLinks.length,
      hasMore: pageOffset + sliced.length < allLinks.length,
    });
  } catch (err) {
    console.error('Error listing links:', err);
    return res.status(500).json({ error: 'Không thể tải danh sách đường dẫn.' });
  }
});

// Create a shortened link without requiring sign-in
app.post('/api/links', createLinkLimiter, async (req, res) => {
  const clientId = getClientId(req);
  if (!clientId) {
    return res.status(400).json({ error: 'Thiếu mã định danh trình duyệt, vui lòng tải lại trang.' });
  }

  const normalized = normalizeUrl(req.body?.originalUrl);
  if (!normalized) {
    return res.status(400).json({
      error: 'Vui lòng nhập đường dẫn web công khai hợp lệ (bắt đầu bằng http:// hoặc https://).',
    });
  }

  const desiredAlias = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (title.length > 120) {
    return res.status(400).json({ error: 'Ghi chú / tiêu đề tối đa 120 ký tự.' });
  }

  if (desiredAlias) {
    if (!CODE_REGEX.test(desiredAlias)) {
      return res.status(400).json({
        error: 'Tên rút gọn tùy chỉnh gồm 3–40 ký tự (chữ, số, dấu - hoặc _).',
      });
    }
    if (RESERVED_CODES.has(desiredAlias.toLowerCase())) {
      return res.status(409).json({
        error: 'Tên rút gọn này được hệ thống sử dụng, vui lòng chọn tên khác.',
      });
    }
  }

  const ownerId = `guest:${clientId}`;

  try {
    let finalCode = desiredAlias;
    const nowMs = Date.now();
    const baseDoc = {
      originalUrl: normalized,
      ownerId,
      isActive: true,
      permanent: true,
      clickCount: 0,
      dailyClicks: {},
      referrerCounts: {},
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (title) {
      baseDoc.title = title;
    }

    if (finalCode) {
      try {
        await db.collection('links').doc(finalCode).create({
          ...baseDoc,
          code: finalCode,
        });
      } catch (err) {
        if (err?.code === 6 || String(err?.message || '').includes('ALREADY_EXISTS')) {
          return res.status(409).json({
            error: 'Tên rút gọn này đã có người sử dụng, vui lòng chọn tên khác.',
          });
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
        return res.status(503).json({ error: 'Không thể tạo mã rút gọn lúc này, vui lòng thử lại.' });
      }
    }

    return res.status(201).json({
      link: {
        id: finalCode,
        code: finalCode,
        originalUrl: normalized,
        title,
        isActive: true,
        permanent: true,
        clickCount: 0,
        dailyClicks: {},
        referrerCounts: {},
        createdAt: nowMs,
        updatedAt: nowMs,
        lastClickedAt: null,
      },
    });
  } catch (err) {
    console.error('Error creating link:', err);
    return res.status(500).json({ error: 'Không thể tạo đường dẫn lúc này, vui lòng thử lại.' });
  }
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
    if (req.body?.isActive !== undefined) {
      updates.isActive = Boolean(req.body.isActive);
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

async function handleRedirect(req, res) {
  const code = typeof req.params.code === 'string' ? req.params.code.trim() : '';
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

    const dayKey = getDateKey();
    const refHost = extractReferrerHost(req.get('referer'));

    try {
      await ref.set(
        {
          clickCount: FieldValue.increment(1),
          lastClickedAt: FieldValue.serverTimestamp(),
          dailyClicks: {
            [dayKey]: FieldValue.increment(1),
          },
          referrerCounts: {
            [refHost]: FieldValue.increment(1),
          },
        },
        { merge: true }
      );
    } catch (updateErr) {
      console.error('Failed to increment click stats for', code, updateErr);
    }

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

app.get('/r/:code', handleRedirect);

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, { index: false }));

app.get('/', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.get('/:code', (req, res, next) => {
  const { code } = req.params;
  if (!code || code.includes('.') || RESERVED_CODES.has(code.toLowerCase())) {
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

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`LinkGo server listening at http://localhost:${port}`);
});
