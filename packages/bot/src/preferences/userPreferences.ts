/**
 * User Privacy and Precision Preferences (#1248)
 *
 * Bot responses that render a financial amount must respect each user's
 * stored precision and privacy preferences instead of always showing full
 * detail. This module owns the preference store contract and the one
 * formatting function every amount-rendering response should call through.
 */

export type PrivacyMode = 'full' | 'masked' | 'hidden';

export interface UserPreferences {
  /** Decimal places to display. Clamped to [0, MAX_PRECISION]. */
  readonly precision: number;
  readonly privacyMode: PrivacyMode;
}

export const MIN_PRECISION = 0;
export const MAX_PRECISION = 8;

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  precision: 2,
  privacyMode: 'full',
};

export interface UserPreferencesStore {
  get(userId: string): Promise<UserPreferences>;
  set(userId: string, preferences: Partial<UserPreferences>): Promise<UserPreferences>;
}

function clampPrecision(precision: number): number {
  if (!Number.isFinite(precision)) return DEFAULT_USER_PREFERENCES.precision;
  return Math.min(MAX_PRECISION, Math.max(MIN_PRECISION, Math.trunc(precision)));
}

/**
 * Default store: in-memory only, matching how most of this bot's per-user
 * state already behaves (see RoleGate's role cache, for example). Swap in a
 * durable implementation (same pattern as StateMachineInstanceStore) when
 * preferences need to survive a restart.
 */
export class InMemoryUserPreferencesStore implements UserPreferencesStore {
  private preferences = new Map<string, UserPreferences>();

  async get(userId: string): Promise<UserPreferences> {
    return this.preferences.get(userId) ?? DEFAULT_USER_PREFERENCES;
  }

  async set(userId: string, update: Partial<UserPreferences>): Promise<UserPreferences> {
    const current = await this.get(userId);
    const next: UserPreferences = {
      precision: update.precision !== undefined ? clampPrecision(update.precision) : current.precision,
      privacyMode: update.privacyMode ?? current.privacyMode,
    };
    this.preferences.set(userId, next);
    return next;
  }
}

/**
 * Fixed-width masked placeholder for `hidden` mode. Never derived from the
 * real amount, so no information about its magnitude leaks.
 */
const HIDDEN_PLACEHOLDER = '••••••';

/**
 * Format a decimal amount string for display, honoring a user's precision
 * and privacy preferences.
 *
 *  - `full`:   rounds to `preferences.precision` decimal places.
 *  - `masked`: rounds the same way, then replaces every digit except the
 *              leading one with `•`, so relative order of magnitude stays
 *              visible (e.g. "123.45" -> "1••.••") but the exact value doesn't.
 *  - `hidden`: returns a fixed placeholder with no relation to the amount.
 *
 * Throws on an amount that isn't a finite decimal number, since silently
 * showing "0" (or any other fallback) for malformed input would itself be
 * exposing a wrong amount rather than refusing to render one.
 */
export function formatAmountForDisplay(
  amount: string | number,
  preferences: UserPreferences,
  options: { symbol?: string } = {}
): string {
  const numeric = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(numeric)) {
    throw new RangeError(`formatAmountForDisplay: "${amount}" is not a finite decimal amount`);
  }

  if (preferences.privacyMode === 'hidden') {
    return options.symbol ? `${HIDDEN_PLACEHOLDER} ${options.symbol}` : HIDDEN_PLACEHOLDER;
  }

  const precision = clampPrecision(preferences.precision);
  const rounded = numeric.toFixed(precision);

  const formatted = preferences.privacyMode === 'masked' ? maskDigits(rounded) : rounded;
  return options.symbol ? `${formatted} ${options.symbol}` : formatted;
}

/** Replace every digit after the first with `•`, leaving sign and separators intact. */
function maskDigits(value: string): string {
  let firstDigitMasked = false;
  let result = '';
  for (const char of value) {
    if (char >= '0' && char <= '9') {
      if (!firstDigitMasked) {
        result += char;
        firstDigitMasked = true;
      } else {
        result += '•';
      }
    } else {
      result += char;
    }
  }
  return result;
}
