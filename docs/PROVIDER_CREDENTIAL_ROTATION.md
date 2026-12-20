# Provider credential rotation runbook

Covers rotating a webhook provider's credential (`{PROVIDER}_WEBHOOK_SECRET`)
without downtime, using `WebhookSecretManager` (`src/Gateway/WebhookSecretManager.ts`).
For the separate at-rest encryption keyring, see
[`ENCRYPTION_KEY_ROTATION.md`](ENCRYPTION_KEY_ROTATION.md).

`WebhookSecretManager` loads `{PROVIDER}_WEBHOOK_SECRET` and an optional
`{PROVIDER}_WEBHOOK_SECRET_PREVIOUS` for each of `STELLAR`, `TELEGRAM`,
`DISCORD`, `GITHUB`, `STRIPE`, and the generic `WEBHOOK` fallback. While both
are set, signature verification accepts either, so in-flight webhooks signed
with the old secret still validate during the overlap window — this is what
makes the rotation zero-downtime.

## Normal online rotation

1. Generate a new secret in the provider's dashboard (GitHub, Stripe, …) or
   your secrets system. Do not put secret material in source control, logs,
   or chat.
2. Set `{PROVIDER}_WEBHOOK_SECRET_PREVIOUS=<old secret>` and
   `{PROVIDER}_WEBHOOK_SECRET=<new secret>` together in the same deploy.
   Setting only the new value first would make requests still arriving
   signed with the old secret fail immediately — that is the downtime this
   runbook exists to avoid.
3. Update the secret in the provider's dashboard to the new value. Most
   providers re-sign new deliveries with the new secret immediately but keep
   delivering in-flight retries signed with the old one for some window.
4. Confirm `WebhookSecretManager.getRotationInfo(provider).isRotating` is
   `true` and `secretCount` is `2` — both secrets are now active.
5. Watch webhook delivery logs for the provider during the overlap window.
   A verification failure here, with both secrets configured, means the
   provider is sending something neither secret can verify — stop and
   investigate before going further, do not remove the previous secret yet.
6. After the provider's documented retry/redelivery window has fully
   elapsed with no verification failures (the window is provider-specific —
   check their webhook docs; absent other guidance, wait at least 24h),
   remove `{PROVIDER}_WEBHOOK_SECRET_PREVIOUS` and redeploy.
7. **Verify the old credential is retired**, not just removed from this
   service's config: run `node scripts/ops/check-stale-rotations.mjs` (see
   below) to confirm no provider is still reporting `isRotating: true` past
   your rotation window, and separately revoke/delete the old secret value
   in the provider's own dashboard so it can no longer authenticate anything
   even if leaked.

## Emergency rotation (suspected leak)

If the current secret is suspected compromised, there is no safe overlap
window — skip step 2's `_PREVIOUS` step for the leaked secret specifically:

1. Generate a new secret and set `{PROVIDER}_WEBHOOK_SECRET` to it alone
   (no `_PREVIOUS`) — this intentionally drops zero-downtime for this one
   rotation, trading a brief window of rejected legitimate deliveries for
   immediately invalidating the leaked secret.
2. Revoke the leaked secret in the provider's dashboard immediately.
3. Re-deliver any webhooks the provider dropped during the gap, if the
   provider supports manual redelivery.

## Verifying old credentials are retired

`scripts/ops/check-stale-rotations.mjs` flags any provider still in an
overlapping (`isRotating: true`) state after a configurable threshold
(default 48h), so a `_PREVIOUS` variable left behind by mistake after step 6
doesn't go unnoticed indefinitely:

```sh
node scripts/ops/check-stale-rotations.mjs
node scripts/ops/check-stale-rotations.mjs --max-age-hours 24
```

It exits non-zero and lists the stale provider(s) if any rotation has been
open longer than the threshold. Note `rotatedAt` is tracked in-memory by
`WebhookSecretManager` and reset on process restart — this check only
catches rotations still open on the currently-running process, not ones a
restart may have reset the clock on. Treat it as a reminder on top of the
manual revocation in the provider's dashboard (step 7), not a replacement
for it.
