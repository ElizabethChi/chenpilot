import { describe, it, expect, beforeEach } from '@jest/globals';
import {
  InMemoryUserPreferencesStore,
  formatAmountForDisplay,
  DEFAULT_USER_PREFERENCES,
  MAX_PRECISION,
} from '../../packages/bot/src/preferences/userPreferences';

describe('InMemoryUserPreferencesStore (#1248)', () => {
  let store: InMemoryUserPreferencesStore;

  beforeEach(() => {
    store = new InMemoryUserPreferencesStore();
  });

  it('success: returns default preferences for a user who never set any', async () => {
    expect(await store.get('user-1')).toEqual(DEFAULT_USER_PREFERENCES);
  });

  it('success: set() persists a partial update and get() returns the merged result', async () => {
    await store.set('user-1', { precision: 4 });
    const prefs = await store.get('user-1');
    expect(prefs.precision).toBe(4);
    expect(prefs.privacyMode).toBe(DEFAULT_USER_PREFERENCES.privacyMode);
  });

  it('boundary: precision above MAX_PRECISION is clamped down', async () => {
    const prefs = await store.set('user-1', { precision: 50 });
    expect(prefs.precision).toBe(MAX_PRECISION);
  });

  it('boundary: negative precision is clamped to zero', async () => {
    const prefs = await store.set('user-1', { precision: -5 });
    expect(prefs.precision).toBe(0);
  });

  it('boundary: non-finite precision falls back to the default', async () => {
    const prefs = await store.set('user-1', { precision: NaN });
    expect(prefs.precision).toBe(DEFAULT_USER_PREFERENCES.precision);
  });

  it("each user's preferences are independent", async () => {
    await store.set('user-a', { precision: 6 });
    await store.set('user-b', { precision: 0 });
    expect((await store.get('user-a')).precision).toBe(6);
    expect((await store.get('user-b')).precision).toBe(0);
  });
});

describe('formatAmountForDisplay (#1248)', () => {
  it('success: full privacy mode rounds to the requested precision', () => {
    expect(formatAmountForDisplay('123.456789', { precision: 2, privacyMode: 'full' })).toBe('123.46');
    expect(formatAmountForDisplay(123.4, { precision: 4, privacyMode: 'full' })).toBe('123.4000');
  });

  it('boundary: precision 0 shows no decimal point', () => {
    expect(formatAmountForDisplay('99.9', { precision: 0, privacyMode: 'full' })).toBe('100');
  });

  it('boundary: a negative amount keeps its sign and masks only digits', () => {
    expect(formatAmountForDisplay('-123.45', { precision: 2, privacyMode: 'masked' })).toBe('-1••.••');
  });

  it('success: masked mode hides every digit but the first, preserving magnitude and separators', () => {
    expect(formatAmountForDisplay('123.45', { precision: 2, privacyMode: 'masked' })).toBe('1••.••');
    expect(formatAmountForDisplay('5', { precision: 0, privacyMode: 'masked' })).toBe('5');
  });

  it('success: hidden mode never reveals any digit of the real amount', () => {
    const result = formatAmountForDisplay('999999.99', { precision: 2, privacyMode: 'hidden' });
    expect(result).not.toMatch(/\d/);
  });

  it('success: an optional symbol is appended consistently across all privacy modes', () => {
    expect(formatAmountForDisplay('10', { precision: 2, privacyMode: 'full' }, { symbol: 'XLM' })).toBe('10.00 XLM');
    expect(formatAmountForDisplay('10', { precision: 2, privacyMode: 'hidden' }, { symbol: 'XLM' })).toMatch(/XLM$/);
  });

  it('failure case: a non-numeric amount throws rather than silently showing a wrong value', () => {
    expect(() => formatAmountForDisplay('not-a-number', { precision: 2, privacyMode: 'full' })).toThrow(RangeError);
  });

  it('boundary: a precision above MAX_PRECISION supplied directly to formatAmountForDisplay is still clamped', () => {
    expect(formatAmountForDisplay('1.123456789', { precision: 20, privacyMode: 'full' })).toBe(
      (1.123456789).toFixed(MAX_PRECISION)
    );
  });
});
