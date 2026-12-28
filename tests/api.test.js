import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  MAX_REFERRER_KEYS,
  isBotUserAgent,
  detectDeviceType,
  appendUtmParams,
  getDateKey,
  normalizeTags,
  parseBulkUrls,
  resolveReferrerKey,
} from '../shared/linkRules.js';

test('isBotUserAgent detects preview bots and crawlers while allowing browsers', () => {
  assert.equal(isBotUserAgent('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'), true);
  assert.equal(isBotUserAgent('TelegramBot (like TwitterBot)'), true);
  assert.equal(isBotUserAgent('ZaloPC-win32/1.0'), true);
  assert.equal(isBotUserAgent('Discordbot/2.0'), true);
  assert.equal(isBotUserAgent('curl/8.5.0'), true);
  assert.equal(
    isBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'),
    false
  );
  assert.equal(
    isBotUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36'),
    false
  );
});

test('detectDeviceType classifies mobile, tablet, and desktop user agents', () => {
  assert.equal(
    detectDeviceType('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'),
    'mobile'
  );
  assert.equal(
    detectDeviceType('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15'),
    'tablet'
  );
  assert.equal(
    detectDeviceType('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0'),
    'desktop'
  );
});

test('getDateKey formats dates in Vietnam timezone (Asia/Ho_Chi_Minh, UTC+7)', () => {
  // 2026-12-27T18:30:00Z == 2026-12-28 01:30:00+07:00
  assert.equal(getDateKey(new Date('2026-12-27T18:30:00Z')), '2026-12-28');
  assert.equal(getDateKey(new Date('2026-12-27T16:59:00Z')), '2026-12-27');
});

test('appendUtmParams appends UTM tracking parameters safely', () => {
  const result = appendUtmParams('https://example.com/sale?ref=home', {
    source: 'facebook',
    medium: 'social',
    campaign: 'tet_2027',
  });
  assert.equal(
    result,
    'https://example.com/sale?ref=home&utm_source=facebook&utm_medium=social&utm_campaign=tet_2027'
  );
  assert.equal(appendUtmParams('http://127.0.0.1/bad', { source: 'fb' }), null);
});

test('resolveReferrerKey caps distinct referrer hosts and groups overflow into Khác', () => {
  const existing = {};
  for (let i = 0; i < MAX_REFERRER_KEYS; i++) {
    existing[`site-${i}.example.com`] = 1;
  }
  assert.equal(resolveReferrerKey('site-0.example.com', existing), 'site-0.example.com');
  assert.equal(resolveReferrerKey('brand-new-spammer.example.com', existing), 'Khác');
  assert.equal(resolveReferrerKey('google.com', {}), 'google.com');
});

test('normalizeTags deduplicates, trims hashes, and caps at 5 tags', () => {
  assert.deepEqual(normalizeTags(' #cong-viec , Cong-Viec, marketing, a, b, c, d '), [
    'cong-viec',
    'marketing',
    'a',
    'b',
    'c',
  ]);
  assert.deepEqual(normalizeTags(['  tai-lieu  ', '', '   ']), ['tai-lieu']);
});

test('parseBulkUrls trims lines, drops empties, and caps at 20 URLs', () => {
  const raw = ['https://a.com', '', '   ', 'https://b.com', ...Array.from({ length: 25 }, (_, i) => `https://s${i}.com`)].join('\n');
  const parsed = parseBulkUrls(raw);
  assert.equal(parsed.length, 20);
  assert.equal(parsed[0], 'https://a.com');
  assert.equal(parsed[1], 'https://b.com');
});

test('scrypt password hashing and timingSafeEqual verification round-trip', () => {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync('MatKhau@123', salt, 32).toString('hex');
  const check = (candidate) => {
    const actual = crypto.scryptSync(candidate, salt, 32);
    const expected = Buffer.from(hash, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  };
  assert.equal(check('MatKhau@123'), true);
  assert.equal(check('sai-mat-khau'), false);
});
