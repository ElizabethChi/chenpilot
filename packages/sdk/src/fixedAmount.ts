/**
 * SDK fixed-precision decimal helpers (#622).
 *
 * A self-contained BigInt-backed decimal used wherever the SDK touches asset
 * amounts. Kept local so the SDK does not depend on backend-only modules while
 * preserving the same canonical semantics (scaled integers, no `number`).
 */

const DECIMAL_REGEX = /^(-)?(\d+)(?:\.(\d+))?$/;
const EXPONENT_NOTATION = /[eE]/;

/**
 * Parse a public amount into scaled integer units.
 *
 * JavaScript numbers are rejected, including safe integers, fractions, and
 * values past `Number.MAX_SAFE_INTEGER`. Callers must pass a canonical
 * decimal string: no exponent notation, and no more fractional digits than
 * `decimals`. Zero (`"0"`) is valid.
 */
export function parsePublicAmount(value: unknown, decimals: number): bigint {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
      throw new Error(
        `Unsafe numeric amount ${String(value)}: values that are not safe integers, including those above Number.MAX_SAFE_INTEGER, must not be passed as numbers`
      );
    }
    throw new Error(
      `Numeric amount ${String(value)} is not accepted; pass a canonical decimal string`
    );
  }
  return parseScaledAmount(value, decimals);
}

/** Parse a decimal string into scaled integer units at `decimals` places. */
export function parseScaledAmount(value: unknown, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`decimals must be an integer in [0, 18], got ${decimals}`);
  }
  if (typeof value !== "string") {
    throw new Error(
      `Invalid decimal amount: expected a canonical string, got ${typeof value}`
    );
  }
  if (EXPONENT_NOTATION.test(value)) {
    throw new Error(
      `Invalid decimal amount: "${value}" uses exponent notation; pass a canonical decimal string`
    );
  }
  const m = DECIMAL_REGEX.exec(value);
  if (!m) throw new Error(`Invalid decimal amount: "${value}"`);
  const [, sign, int, frac = ""] = m;
  if (frac.length > decimals) {
    throw new Error(
      `Amount "${value}" exceeds precision (max ${decimals} decimal places)`
    );
  }
  const mul = sign === "-" ? -1n : 1n;
  const scaled =
    BigInt(int) * 10n ** BigInt(decimals) +
    BigInt(frac.padEnd(decimals, "0") || "0");
  return mul * scaled;
}

/** Serialize scaled units to a canonical decimal string. */
export function serializeScaledAmount(units: bigint, decimals: number): string {
  if (units === 0n) return "0";
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const scale = 10n ** BigInt(decimals);
  const intPart = abs / scale;
  const frac = (abs % scale)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  const body = frac ? `${intPart}.${frac}` : intPart.toString();
  return negative ? `-${body}` : body;
}

/**
 * Sum decimal strings at `decimals` places and return a canonical string.
 * All arithmetic is integer-based; nothing passes through `number`.
 */
export function sumAmounts(values: string[], decimals: number): string {
  let total = 0n;
  for (const v of values) {
    total += parseScaledAmount(v, decimals);
  }
  return serializeScaledAmount(total, decimals);
}

/**
 * How {@link roundForDisplay} resolves a dropped fractional remainder (#1238).
 *
 * `formatAmount`-style helpers across the SDK show full precision and never
 * round, so two independent call sites that each reduce an amount to fewer
 * decimal places for display (a wallet UI, a CLI table) had no shared rule to
 * agree on and could render the same underlying amount differently. These
 * three modes are exhaustive and explicit so a caller picks one on purpose
 * rather than relying on whatever `toFixed`-style rounding a UI framework
 * happens to default to.
 */
export type RoundingMode = "halfAwayFromZero" | "halfEven" | "truncate";

/**
 * Round a scaled amount down to fewer decimal places for display, as a
 * canonical decimal string. Deterministic: same inputs always produce the
 * same output, independent of locale or floating-point rounding.
 *
 * `units`/`decimals` describe the exact stored amount (as `parseScaledAmount`
 * would produce); `displayDecimals` is how many fractional digits to keep.
 * `displayDecimals >= decimals` returns the exact amount unchanged, scaled up
 * with trailing zeros is never implied: {@link serializeScaledAmount} already
 * drops trailing zeros, and this function does too, so a rounding mode never
 * affects an amount it would not otherwise touch.
 */
export function roundForDisplay(
  units: bigint,
  decimals: number,
  displayDecimals: number,
  mode: RoundingMode = "halfAwayFromZero"
): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`decimals must be an integer in [0, 18], got ${decimals}`);
  }
  if (!Number.isInteger(displayDecimals) || displayDecimals < 0) {
    throw new Error(
      `displayDecimals must be a non-negative integer, got ${displayDecimals}`
    );
  }
  if (displayDecimals >= decimals) {
    return serializeScaledAmount(units, decimals);
  }

  const negative = units < 0n;
  const abs = negative ? -units : units;
  const dropped = decimals - displayDecimals;
  const divisor = 10n ** BigInt(dropped);
  let kept = abs / divisor;
  const remainder = abs % divisor;

  if (remainder !== 0n) {
    const remainderTimesTwo = remainder * 2n;
    let roundUp: boolean;
    if (mode === "truncate") {
      roundUp = false;
    } else if (remainderTimesTwo < divisor) {
      roundUp = false;
    } else if (remainderTimesTwo > divisor) {
      roundUp = true;
    } else {
      // Exactly halfway: the two non-truncating modes disagree only here.
      roundUp = mode === "halfAwayFromZero" ? true : kept % 2n === 1n;
    }
    if (roundUp) kept += 1n;
  }

  const result = negative ? -kept : kept;
  return serializeScaledAmount(result, displayDecimals);
}
