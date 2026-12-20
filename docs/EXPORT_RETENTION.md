# Export Retention and Deletion

Retention and deletion rules for generated exports, across every place they
currently live, and what deletes them.

## Where generated exports live today

| Storage layer | What's held there | Lifetime without this policy |
| --- | --- | --- |
| `DataExportService`'s in-memory job store (`exportJobs` in `src/services/DataExportService.ts`) | Completed/pending/failed `ExportJob` records, including the full `UserProfileExport` payload, created by `requestAsyncExport` and read back by `getExportJob`/`getExportData`/`getExportBuffer`. | Indefinite — bounded only by process restarts (the store is an in-memory `Map`, so it does not survive a restart at all) or an explicit call to `clearUserExports`/`purgeExpiredExports`. |
| Audit log (`AuditLog` entity, via `auditLogService`) | A record that an export was requested, denied, or accessed cross-user — not the export payload itself. | Governed by the audit log's own retention, out of scope for this document. |
| Synchronous export responses (`exportUserDataAsCsv`/`exportUserDataAsBuffer`/`exportUserDataAsCsvBuffer`) | Nothing persisted server-side at all — the payload is generated and returned in the same request. | N/A — there is nothing to retain or delete; the client is the only place the data lives after the response completes. |

The two rows that matter for this policy are the in-memory job store (which
holds the only server-side copy of generated export *data*) and the audit
log (which records that an export happened, without the data itself).

## Retention rule

**A completed `ExportJob` is retained for 30 minutes after `completedAt`,
then deleted.** A job that never reaches `completed` (stuck `pending`/
`processing`, or `failed`) is retained for the same 30 minutes from
`createdAt` instead, since it has no `completedAt` — this deliberately also
reaps jobs abandoned mid-flight rather than letting them linger forever.

Thirty minutes is chosen to comfortably cover "the user requested an export
and is downloading it in the same session," which is the only use case
`getExportJob`/`getExportData`/`getExportBuffer` are built for — there is no
"my export from yesterday" feature, so there is no reason to keep export
payloads around longer than one active session needs them for.

This is enforced by `DataExportService.purgeExpiredExports(maxAgeMs, now?)`
(added alongside this document), which removes every job whose relevant
timestamp is older than `maxAgeMs` and returns the ids it removed. It does
**not** run on a timer by itself — call it from whatever scheduled-job
mechanism this service already uses for periodic maintenance, on an interval
shorter than the retention window (e.g. every 5-10 minutes), passing the
30-minute window above. Until that scheduling is wired up, the in-memory
store still only lives as long as the process does, but a long-running
process without the scheduled call will accumulate jobs for its full
uptime — wiring up the schedule is a deployment responsibility, not
something this document can enforce by itself.

## Deletion on request

`DataExportService.clearUserExports(userId)` deletes every export job for a
given user immediately, regardless of age. Call this as part of any account
deletion or "forget my data" flow — it is the mechanism that makes sure a
deleted account's export payloads do not sit in the job store for the rest
of the 30-minute window after the account itself is gone.

## What this policy does not cover

- **Audit log entries** referencing export actions (`AuditAction.PERMISSION_DENIED`
  and similar, logged by `auditLogService.log` from within
  `DataExportService`) are not deleted by `purgeExpiredExports` or
  `clearUserExports` — they are audit history, not export payload, and
  follow the audit log's own retention policy.
- **Client-side copies.** Once `getExportBuffer`/`exportUserDataAsCsvBuffer`
  has returned a payload to the caller, this service has no way to delete a
  copy the client has already downloaded. Retention here only covers what
  this service itself stores.
- **Persistent export storage** (a file store, S3, or similar). At the time
  of writing, `DataExportService` holds export data only in-process memory
  — there is no persistent export artifact storage layer in this codebase to
  write a retention rule for. If one is added later, give it its own
  explicit retention rule here rather than assuming the 30-minute in-memory
  rule applies to it; a durable store almost certainly needs a different
  (likely shorter, given it is more durable) window.
