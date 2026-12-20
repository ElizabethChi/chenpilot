const assert = require('node:assert/strict');
const { test } = require('node:test');
const { findStaleRotations, parseMaxAgeHours } = require('../check-stale-rotations.cjs');

const HOUR = 60 * 60 * 1000;

test('findStaleRotations (#1271): success - a non-rotating provider is never flagged', () => {
  const stale = findStaleRotations([{ provider: 'github', isRotating: false }], 48 * HOUR);
  assert.deepEqual(stale, []);
});

test('findStaleRotations (#1271): success - a rotating provider within the threshold is not flagged', () => {
  const now = Date.now();
  const stale = findStaleRotations(
    [{ provider: 'github', isRotating: true, rotatedAt: new Date(now - 1 * HOUR) }],
    48 * HOUR,
    () => now
  );
  assert.deepEqual(stale, []);
});

test('findStaleRotations (#1271): failure - a rotating provider past the threshold is flagged', () => {
  const now = Date.now();
  const stale = findStaleRotations(
    [{ provider: 'github', isRotating: true, rotatedAt: new Date(now - 72 * HOUR) }],
    48 * HOUR,
    () => now
  );
  assert.equal(stale.length, 1);
  assert.equal(stale[0].provider, 'github');
});

test('findStaleRotations (#1271): boundary - exactly at the threshold counts as stale (inclusive)', () => {
  const now = Date.now();
  const stale = findStaleRotations(
    [{ provider: 'github', isRotating: true, rotatedAt: new Date(now - 48 * HOUR) }],
    48 * HOUR,
    () => now
  );
  assert.equal(stale.length, 1);
});

test('findStaleRotations (#1271): boundary - a rotating provider with no rotatedAt timestamp is skipped, not flagged', () => {
  const stale = findStaleRotations([{ provider: 'github', isRotating: true }], 0);
  assert.deepEqual(stale, []);
});

test('findStaleRotations (#1271): checks every provider independently', () => {
  const now = Date.now();
  const stale = findStaleRotations(
    [
      { provider: 'github', isRotating: true, rotatedAt: new Date(now - 72 * HOUR) },
      { provider: 'stripe', isRotating: true, rotatedAt: new Date(now - 1 * HOUR) },
      { provider: 'stellar', isRotating: false },
    ],
    48 * HOUR,
    () => now
  );
  assert.deepEqual(
    stale.map((s) => s.provider),
    ['github']
  );
});

test('parseMaxAgeHours (#1271): defaults to 48 when --max-age-hours is not given', () => {
  assert.equal(parseMaxAgeHours([]), 48);
});

test('parseMaxAgeHours (#1271): parses an explicit value', () => {
  assert.equal(parseMaxAgeHours(['--max-age-hours', '24']), 24);
});

test('parseMaxAgeHours (#1271): boundary - zero is allowed (flags every open rotation)', () => {
  assert.equal(parseMaxAgeHours(['--max-age-hours', '0']), 0);
});

test('parseMaxAgeHours (#1271): failure - a negative value throws rather than silently disabling the check', () => {
  assert.throws(() => parseMaxAgeHours(['--max-age-hours', '-5']), RangeError);
});

test('parseMaxAgeHours (#1271): failure - a non-numeric value throws', () => {
  assert.throws(() => parseMaxAgeHours(['--max-age-hours', 'soon']), RangeError);
});
