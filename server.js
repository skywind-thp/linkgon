import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.use(express.json({ limit: '64kb' }));

const CODE_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;
const RESERVED_CODES = new Set([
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

function isSafeHttpUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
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
  <title>${escapeHtml(title)} — LinkGọn</title>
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
    <a class="btn" href="/">Về trang chủ LinkGọn</a>
  </div>
</body>
</html>`;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/links/check', async (req, res) => {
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

async function handleRedirect(req, res) {
  const code = typeof req.params.code === 'string' ? req.params.code.trim() : '';
  if (!CODE_REGEX.test(code)) {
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
          message: 'Liên kết này có thể đã bị xóa hoặc chưa từng được tạo.',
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

    try {
      await ref.update({
        clickCount: FieldValue.increment(1),
        lastClickedAt: FieldValue.serverTimestamp(),
      });
    } catch (updateErr) {
      console.error('Failed to increment clickCount for', code, updateErr);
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

app.use((_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`LinkGọn server listening at http://localhost:${port}`);
});
