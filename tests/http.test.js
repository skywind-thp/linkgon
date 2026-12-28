import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app, createRateLimiter } from '../server.js';

async function startTestServer(expressApp) {
  return new Promise((resolve) => {
    const server = http.createServer(expressApp);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('GET /api/health returns ok:true and security headers', async () => {
  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const body = await res.json();
    assert.deepEqual(body, { ok: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('DELETE /api/links/:code enforces permanent storage (HTTP 403)', async () => {
  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/links/abc123`, { method: 'DELETE' });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.error, /trọn đời/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/unknown returns JSON 404', async () => {
  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/khong-ton-tai`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.ok(body.error);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /r/ab+ (invalid code preview) returns HTTP 404', async () => {
  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/r/ab+`);
    assert.equal(res.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/links rejects missing X-Client-Id with HTTP 400', async () => {
  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ originalUrl: 'https://example.com' }),
    });
    assert.equal(res.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('createRateLimiter returns HTTP 429 after max requests in window', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 2, message: 'Too fast' });
  const makeReq = () => ({ ip: '203.0.113.10', baseUrl: '', path: '/api/test' });
  const makeRes = () => {
    const state = { statusCode: 200, body: null, headers: {} };
    return {
      state,
      setHeader(k, v) { state.headers[k] = v; },
      status(code) { state.statusCode = code; return this; },
      json(data) { state.body = data; return this; },
    };
  };

  let nextCalls = 0;
  const r1 = makeRes();
  limiter(makeReq(), r1, () => { nextCalls += 1; });
  const r2 = makeRes();
  limiter(makeReq(), r2, () => { nextCalls += 1; });
  const r3 = makeRes();
  limiter(makeReq(), r3, () => { nextCalls += 1; });

  assert.equal(nextCalls, 2);
  assert.equal(r3.state.statusCode, 429);
  assert.equal(r3.state.body.error, 'Too fast');
});
