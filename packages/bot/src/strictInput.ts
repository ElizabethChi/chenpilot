/**
 * Strict numeric input parsing for workflow steps (#1316)
 *
 * `parseInt(input)` coerces far more than a user-facing "enter a number"
 * prompt should accept: it silently ignores trailing garbage ("5abc" ->
 * 5), accepts a leading sign ("+5", "-5"), truncates a fraction ("5.9" ->
 * 5) instead of rejecting it, and has no magnitude limit (a huge digit
 * string still parses, losing precision past Number.MAX_SAFE_INTEGER
 * without any indication). `parseStrictPositiveInteger` rejects all of
 * that and only accepts an unsigned, whole, safe-magnitude integer.
 */

/** Longest digit string accepted before even attempting to parse it as a number. */
const MAX_DIGIT_LENGTH = 15;

/**
 * Parses `input` as a strict, unsigned positive integer. Returns `null`
 * (never throws) for anything that isn't exactly one or more digits once
 * surrounding whitespace is trimmed -- no sign, no decimal point, no
 * trailing or leading non-digit text, and no magnitude beyond what can
 * be represented exactly as a JS number.
 */
export function parseStrictPositiveInteger(input: string): number | null {
  const trimmed = input.trim();

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  if (trimmed.length > MAX_DIGIT_LENGTH) {
    return null;
  }

  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0) {
    return null;
  }

  return value;
}

/**
 * Parses `input` as a strict positive integer within `[min, max]`
 * (inclusive). Returns `null` for anything `parseStrictPositiveInteger`
 * would reject, or a value outside the bound.
 */
export function parseStrictBoundedInteger(
  input: string,
  min: number,
  max: number
): number | null {
  const value = parseStrictPositiveInteger(input);
  if (value === null || value < min || value > max) {
    return null;
  }
  return value;
}
