# Chain Reorganization and Replay Response

How an operator finds the transactions affected by a Stellar chain
reorganization (or a primary Horizon outage that looks like one) and
reconciles their recorded state, using the reorg-aware finality machinery in
`src/services/finality/`.

This complements `docs/CONTRACT_DEPLOYMENT_RUNBOOK.md` (which covers contract
upgrades) and `docs/RUNBOOK_LOCKS.md`; it does not replace either.

## Background: how a reorg is detected

Every swap, Soroban, and delayed-job transaction carries a
`FinalityStatus` on its `TransactionLifecycle` row
(`src/transactions/TransactionLifecycle.entity.ts`):

- `PENDING` → `CONFIRMING` → `FINAL` is the normal path: observed in a
  ledger, then `ConfirmationDepthTracker` polls until
  `FinalityPolicy.confirmationDepthRequired` ledgers have closed on top of it.
- `CONFIRMING` → `ORPHANED` → `RECONCILING` is the reorg path:
  `AncestryVerifier.verifyAncestry` walks the ledger hash chain backward
  while confirming and detects when the originally-observed ledger is no
  longer canonical.
- `RECONCILING` ends at `FINAL` (the tx landed in a different ledger on the
  reconciliation provider), `ORPHANED` (truly dropped, or the reconciliation
  provider agrees it never landed), or `CONFLICTED` (the two providers
  disagree and need a human).
- `STALE` means the **primary** Horizon stopped advancing — this looks like a
  reorg from the confirmation tracker's point of view but is an outage, not a
  chain event; see "Stale primary vs. real reorg" below.

Every transition above emits a `ReorgEvent`
(`src/services/finality/ReorgEvent.ts`) with `eventType`, the transaction's
id/hash, `previousStatus`/`newStatus`, and a `details` bag that includes
`reorgDepth`, `ledgerSequence`, and which Horizon endpoint reported what.
`ConfirmationDepthTracker` and `ReconciliationService` both extend
`EventEmitter` and emit these — route them to your alerting/log pipeline if
that isn't already wired up; this doc assumes they are visible to the
operator somewhere.

## Step 1 — Identify affected transactions

Query `TransactionLifecycle` for the statuses that mean "a reorg or a
suspected one is in progress or unresolved":

```sql
SELECT id, "operationType", "finalityStatus", "ledgerSequence", "ledgerHash", "updatedAt"
FROM transaction_lifecycle
WHERE "finalityStatus" IN ('ORPHANED', 'RECONCILING', 'CONFLICTED', 'STALE')
ORDER BY "updatedAt" DESC;
```

(Adjust the table/column names if your TypeORM naming strategy differs from
the entity's defaults — check `TransactionLifecycle.entity.ts` for the
authoritative column names if this query returns nothing you expect.)

Cross-reference the matching `ReorgEvent`s in your log pipeline by
`transactionId`/`transactionHash` to get the `details.reorgDepth` and which
Horizon (`details.primaryProvider` / `details.reconciliationProvider`)
reported which ledger — this tells you whether every affected transaction
points at the **same** orphaned ledger sequence (one reorg, several
transactions) or several unrelated ones (treat each independently).

## Step 2 — Confirm it is a real reorg, not noise

A single `ORPHANED` transaction with a small `reorgDepth` (1-2 ledgers) during
normal operation is expected background noise — Stellar's own consensus can
briefly diverge before converging, and `ConfirmationDepthTracker`'s
`confirmationDepthRequired` exists specifically so finality isn't declared
before that settles. Treat it as an incident, not routine, only when any of
these hold:

- `details.reorgDepth` exceeds `FinalityPolicy.ancestryCheckDepth` for the
  network (recommended: mainnet 10, testnet 5, futurenet 3 —
  see `FinalityPolicy.ts`), since `AncestryVerifier` only walks back that far
  and a reorg deeper than that cannot be distinguished from a stuck or wrong
  reconciliation provider.
- Multiple unrelated transactions orphan within the same short window.
- A transaction reaches `CONFLICTED` — the primary and reconciliation
  Horizon endpoints disagree about its outcome, which `AncestryVerifier`
  cannot resolve on its own.

### Stale primary vs. a real reorg

`STALE` is set when the **primary** Horizon stops advancing past
`FinalityPolicy.confirmationTimeoutMs` while a transaction is still
`CONFIRMING` — this is Horizon-endpoint unavailability, not a chain event.
Before treating a `STALE` transaction as part of a reorg:

1. Check whether the primary Horizon (`FinalityPolicy.primaryHorizonUrl`) is
   itself lagging or down (compare its latest ledger to the reconciliation
   endpoint's).
2. If the primary is behind but the reconciliation provider is current and
   agrees the transaction is `FINAL`, this is an outage, not a reorg: restore
   or fail over the primary endpoint; no ledger-state reconciliation is
   needed for the transaction itself.
3. If both endpoints agree the ledger the transaction was in no longer
   exists, treat it as a real reorg and continue with Step 3.

## Step 3 — Reconcile

`ReconciliationService.reconcile(transactionId, txHash)` is the mechanism
that resolves an `ORPHANED`/`STALE` transaction: it queries
`FinalityPolicy.reconciliationHorizonUrl` (which **must** be a genuinely
independent Horizon operator — see the warning on that field in
`FinalityPolicy.ts`; a reconciliation endpoint that shares infrastructure
with the primary cannot tell you anything a primary outage didn't already) up
to `maxReconciliationAttempts` times, `reconciliationRetryDelayMs` apart.

Outcomes, and what each means operationally:

| `ReconciliationResult.outcome` | Meaning                                                         | Operator action                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `tx_found_same_ledger`         | Transaction is actually fine; the orphan/stale signal was transient.                                   | None — lifecycle should settle back toward `FINAL` on its own.                   |
| `tx_found_different_ledger`    | Transaction landed, but in a different ledger than originally recorded (the reorg replaced the chain). | Update any downstream system keyed on the original `ledgerSequence`/`ledgerHash`. |
| `tx_not_found`                 | The reconciliation provider has never seen this transaction.                                           | Treat as dropped: `ORPHANED` is terminal; resubmit if the underlying intent still applies (see Step 4). |
| `provider_unavailable`         | `maxReconciliationAttempts` exceeded without a usable answer.                                          | The lifecycle is force-marked `ORPHANED` (terminal) by `ReconciliationService` itself; investigate the reconciliation endpoint before trusting that verdict. |
| `conflicting_results`          | Primary and reconciliation disagree in a way `ReconciliationService` cannot auto-resolve.              | Manual review required — do not resubmit until you know which provider is right. |

## Step 4 — Decide on replay / resubmission

A transaction that ends at `ORPHANED` means its original submission did not
survive the reorg. Whether to resubmit depends on the operation type's own
idempotency, not on anything the finality layer enforces for you:

- **`soroban`**: safe to re-simulate and resubmit if the contract call is
  naturally idempotent (check the specific contract) or if you can confirm
  via `AncestryVerifier`/the reconciliation provider that no side effect
  from the orphaned attempt actually landed anywhere.
- **`swap`**: re-quote before resubmitting — price/slippage context from the
  original orphaned attempt is stale by the time reconciliation finishes.
- **`delayed_job`**: check `IndexedTransactionGap.entity.ts`/the indexer
  cursor for this transaction's range before replaying, so a resubmission
  does not create a duplicate alongside a job that actually did land.

Never resubmit while a transaction is still `RECONCILING` — wait for a
terminal outcome from Step 3 first; resubmitting earlier risks a duplicate if
reconciliation later reports `tx_found_same_ledger` or
`tx_found_different_ledger`.

## Step 5 — Close out

Record, per affected transaction: the `reorgDepth` and ledger
sequence/hash from its `ReorgEvent`s, the `ReconciliationResult.outcome`,
and whether it was resubmitted. If several transactions shared one orphaned
ledger, record that once at the top rather than per transaction.
