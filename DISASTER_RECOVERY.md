# Disaster Recovery Plan

## Introduction
This document defines the point-in-time disaster recovery (DR) procedures for Chen Pilot's stateful services. It covers RPO/RTO targets, restore prerequisites, step-by-step restoration, integrity verification, and drill result recording.

## Stateful Components
- PostgreSQL primary datastore for user, signing, and workflow data.
- Redis caches, price feeds, and coordination state. Rebuilt or reconciled, not blindly restored.
- Signing metadata: stored in PostgreSQL and possibly files.
- Chain cursors: indexer cursors persisted in PostgreSQL or separate store.

## RPO/RTO Targets
- Recovery Point Objective (RPO): 15 minutes for PostgreSQL (WAL shipped/archived
  at least that often). Redis has no RPO guarantee — see "Stateful Components"
  above; it is rebuilt or reconciled from PostgreSQL and Horizon, not restored
  from a point-in-time snapshot.
- Recovery Time Objective (RTO): 1 hour for full stack restore (PostgreSQL base
  backup + WAL replay, chain-cursor reconciliation, and service restart), from
  the moment a restore is authorized to the moment the stack is accepting
  traffic again.
- These targets are measured and reported in each drill (see "Verification" below).
  A drill that misses either target is a finding against this document, not
  against the operator running it — update the target or the procedure, not
  just the next drill's effort.

## Backup Retention

- **PostgreSQL base backups**: retained for 35 days (covers the longest
  plausible "we didn't notice for a while" discovery window plus margin),
  taken no less often than daily.
- **PostgreSQL WAL**: retained for 7 days past its base backup's retention
  window, so any base backup within the 35-day window can still be replayed
  forward to a specific point in time, not just to the moment the base backup
  itself was taken.
- **Redis snapshots** (if taken at all): retained for 48 hours. Redis holds
  caches, price feeds, and coordination state that are rebuilt or reconciled
  on restore (see "Stateful Components"), not restored verbatim — a longer
  retention window buys nothing here.
- Backups past their retention window are deleted, not archived indefinitely
  — a backup of key material or signing metadata that should never have been
  retrievable past its window is itself a security exposure, not just storage
  cost.
- These are the retention *policy*; this repository does not yet ship the
  automation that enforces it (no backup/retention script exists under
  `scripts/` at the time of writing). Until that automation exists, retention
  is enforced by whatever lifecycle policy is configured on the backup storage
  itself (e.g. an S3 bucket lifecycle rule) — record where that's configured
  the first time you set it up, so a future reader isn't left re-deriving it
  from this document alone.

## Prerequisites
- Access to backup storage (S3, local, etc.)
- Restore host with Docker/local binaries for postgres, redis, etc.
- Environment variables loaded (see .env.example).
- Backups available: PostgreSQL base backup + WAL, Redis snapshot (optional), metadata files.

## Restore Procedure Overview

1. **Authorize and scope.** Confirm the trigger (data loss, corruption, region
   failure) and which components actually need restoring — Redis is rebuilt,
   not restored (see "Stateful Components"), so most drills and most real
   incidents only restore PostgreSQL.
2. **Provision a restore host** per "Prerequisites" above, isolated from
   production traffic until verification (Step 4) passes.
3. **Restore PostgreSQL**: load the chosen base backup, then replay WAL up to
   the target point in time (bounded by the RPO above — you cannot recover
   data written after the last archived WAL segment).
4. **Verify before cutover** — see "Verification" below. Do not point
   production traffic at a restored stack that hasn't passed verification.
5. **Reconcile chain cursors and Redis.** Chain cursors
   (`src/services/stellarIndexer/indexerCursor.entity.ts`) and any Redis state
   are rebuilt from the restored PostgreSQL data and Horizon, not copied from
   a backup — a cursor restored verbatim from before the incident would
   silently reprocess or skip ledgers depending on how far behind it is.
6. **Cut over and record the drill.** Note actual time-to-restore against the
   1-hour RTO, which backup/WAL segments were used, and anything that didn't
   match this document.

## Verification

A restore is not considered successful until:

- [ ] The restored PostgreSQL instance accepts connections and
      `SELECT count(*)` against a handful of core tables (`transaction_lifecycle`,
      the user/auth tables) returns plausible, non-zero counts.
- [ ] The restored data's latest timestamps are consistent with the backup's
      claimed point-in-time — a restore that silently landed hours earlier
      than intended fails verification even if every table is populated.
- [ ] Chain cursor reconciliation (Step 5) completes and the resulting cursor
      position is at or behind the chain's current tip, never ahead of it — a
      cursor ahead of the chain's actual tip means a processed-ledger gap was
      introduced during restore, and this must be treated as a verification
      failure, not patched over silently.
- [ ] Application services start against the restored database without
      migration errors (`npm run migration:show` reports nothing pending that
      the restored backup should already have applied).

### Drill cadence

Run this restore procedure as a drill, against a non-production restore host,
at least quarterly, and immediately after any change to the backup tooling,
retention configuration, or the schema migrations list. Record each drill's
result (pass/fail per verification item above, actual time elapsed) wherever
this team already tracks operational runbook evidence — the same place
`docs/CONTRACT_DEPLOYMENT_RUNBOOK.md` asks for release evidence to be
recorded, so drill history and release history live in one place.