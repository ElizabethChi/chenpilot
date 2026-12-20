#!/usr/bin/env node
// Flags a webhook provider credential rotation (WebhookSecretManager,
// src/Gateway/WebhookSecretManager.ts) left in an overlapping state
// (both _WEBHOOK_SECRET and _WEBHOOK_SECRET_PREVIOUS set) longer than
// expected, per docs/PROVIDER_CREDENTIAL_ROTATION.md step 6-7.
//
// Usage: node -r ts-node/register/transpile-only scripts/ops/check-stale-rotations.cjs [--max-age-hours N]
//
// Caveat (see the doc): rotatedAt is tracked in-memory and resets on
// process restart, so this only catches rotations still open on the
// currently-running process — it supplements, and does not replace,
// manually revoking the old secret in the provider's own dashboard.

const DEFAULT_MAX_AGE_HOURS = 48;

/**
 * @param {Array<{provider: string, isRotating: boolean, rotatedAt?: Date}>} rotationInfos
 * @param {number} maxAgeMs
 * @param {() => number} now
 * @returns {Array<{provider: string, ageMs: number}>}
 */
function findStaleRotations(rotationInfos, maxAgeMs, now = Date.now) {
  const nowMs = now();
  const stale = [];

  for (const info of rotationInfos) {
    if (!info.isRotating) continue;
    if (!info.rotatedAt) continue; // no timestamp to judge staleness by

    const ageMs = nowMs - new Date(info.rotatedAt).getTime();
    if (ageMs >= maxAgeMs) {
      stale.push({ provider: info.provider, ageMs });
    }
  }

  return stale;
}

function parseMaxAgeHours(argv) {
  const index = argv.indexOf('--max-age-hours');
  if (index === -1) return DEFAULT_MAX_AGE_HOURS;
  const value = Number(argv[index + 1]);
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`--max-age-hours must be a non-negative number, got ${argv[index + 1]}`);
  }
  return value;
}

function main() {
  const maxAgeHours = parseMaxAgeHours(process.argv.slice(2));
  const maxAgeMs = maxAgeHours * 60 * 60 * 1000;

  const { WebhookSecretManager } = require('../../src/Gateway/WebhookSecretManager.ts');
  const manager = new WebhookSecretManager();

  const rotationInfos = manager
    .getRegisteredProviders()
    .map((provider) => ({ provider, ...manager.getRotationInfo(provider) }));

  const stale = findStaleRotations(rotationInfos, maxAgeMs);

  if (stale.length === 0) {
    console.log(`[check-stale-rotations] OK: no rotation open longer than ${maxAgeHours}h.`);
    return;
  }

  console.error(`[check-stale-rotations] ${stale.length} stale rotation(s) (older than ${maxAgeHours}h):`);
  for (const { provider, ageMs } of stale) {
    console.error(`  - ${provider}: open for ${(ageMs / (60 * 60 * 1000)).toFixed(1)}h`);
  }
  console.error(
    "\nConfirm the old secret has been revoked in the provider's dashboard, then remove its _PREVIOUS env var."
  );
  process.exitCode = 1;
}

module.exports = { findStaleRotations, parseMaxAgeHours };

if (require.main === module) {
  main();
}
