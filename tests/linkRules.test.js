import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_REGEX,
  CLIENT_ID_REGEX,
  RESERVED_CODES,
  isPrivateOrLocalHost,
  isSafeHttpUrl,
  normalizeUrl,
  extractReferrerHost,
  getDateKey,
} from '../shared/linkRules.js';

test('normalizeUrl normalizes valid public URLs', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('  https://vnexpress.net/tin-tuc?a=1  '), 'https://vnexpress.net/tin-tuc?a=1');
  assert.equal(normalizeUrl('http://sub.domain.org/path'), 'http://sub.domain.org/path');
});

test('normalizeUrl rejects localhost, private IPs, metadata, and dangerous schemes', () => {
  assert.equal(normalizeUrl('http://localhost:8080/test'), null);
  assert.equal(normalizeUrl('http://127.0.0.1/secret'), null);
  assert.equal(normalizeUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(normalizeUrl('http://10.0.0.1/internal'), null);
  assert.equal(normalizeUrl('http://172.16.0.5/internal'), null);
  assert.equal(normalizeUrl('http://192.168.1.1/router'), null);
  assert.equal(normalizeUrl('http://my-service.internal/'), null);
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(normalizeUrl('   '), null);
  assert.equal(normalizeUrl('not-a-domain'), null);
});

test('isPrivateOrLocalHost detects internal hostnames and IPv6 local addresses', () => {
  assert.equal(isPrivateOrLocalHost('localhost'), true);
  assert.equal(isPrivateOrLocalHost('foo.local'), true);
  assert.equal(isPrivateOrLocalHost('[::1]'), true);
  assert.equal(isPrivateOrLocalHost('fd00::1'), true);
  assert.equal(isPrivateOrLocalHost('fe80::1'), true);
  assert.equal(isPrivateOrLocalHost('github.com'), false);
  assert.equal(isPrivateOrLocalHost('linkgo.cloud.run'), false);
});

test('isSafeHttpUrl enforces public URLs without whitespace', () => {
  assert.equal(isSafeHttpUrl('https://github.com/skywind-thp/linkgon'), true);
  assert.equal(isSafeHttpUrl('https://example.com/has space'), false);
  assert.equal(isSafeHttpUrl('ftp://example.com/file'), false);
  assert.equal(isSafeHttpUrl('http://127.0.0.1/'), false);
  assert.equal(isSafeHttpUrl(`https://example.com/${'a'.repeat(2050)}`), false);
});

test('CODE_REGEX and RESERVED_CODES validate aliases properly', () => {
  assert.equal(CODE_REGEX.test('abc'), true);
  assert.equal(CODE_REGEX.test('my-link_2026'), true);
  assert.equal(CODE_REGEX.test('ab'), false);
  assert.equal(CODE_REGEX.test('a'.repeat(41)), false);
  assert.equal(CODE_REGEX.test('bad/slug'), false);
  assert.equal(RESERVED_CODES.has('api'), true);
  assert.equal(RESERVED_CODES.has('admin'), true);
  assert.equal(RESERVED_CODES.has('my-custom-link'), false);
});

test('CLIENT_ID_REGEX enforces recovery code format', () => {
  assert.equal(CLIENT_ID_REGEX.test('0123456789abcdef0123456789abcdef0123'), true);
  assert.equal(CLIENT_ID_REGEX.test('short'), false);
  assert.equal(CLIENT_ID_REGEX.test('bad space token 12345'), false);
});

test('extractReferrerHost and getDateKey format analytics keys cleanly', () => {
  assert.equal(extractReferrerHost('https://www.google.com/search?q=linkgo'), 'google.com');
  assert.equal(extractReferrerHost(''), 'Trực tiếp');
  assert.equal(extractReferrerHost('invalid-url'), 'Trực tiếp');
  assert.equal(getDateKey(new Date('2026-12-28T05:00:00Z')), '2026-12-28');
});
