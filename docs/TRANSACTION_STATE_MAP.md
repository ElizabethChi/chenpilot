# Transaction States: Approval Through Settlement

The authoritative map of transaction states and transitions, for support
staff and anyone reading `TransactionLifecycle` rows or
`src/services/finality/` events. There are two state machines layered on
top of each other, tracked on the same `TransactionLifecycle` row
(`src/transactions/TransactionLifecycle.entity.ts`):

1. **Lifecycle state** (`state`, type `LifecycleState`) — where the
   transaction is in *being built and sent*: from the user's request
   through signing and submission.
2. **Finality status** (`finalityStatus`, type `FinalityStatus`) — once a
   transaction has been submitted and observed in a ledger, whether that
   observation can be trusted yet, tracked by
   `src/services/finality/ConfirmationDepthTracker.ts`.

A transaction only truly "settles" when **both** are in their success
terminal state: `state = "confirmed"` **and** `finalityStatus = "FINAL"`.
`state = "confirmed"` alone means the network accepted it; `finalityStatus`
is what tells you whether that acceptance has survived long enough that a
reorg is no longer expected to undo it (see
`docs/CHAIN_REORG_RESPONSE.md` for what to do when it hasn't).

## Lifecycle state machine

Source of truth: `LifecycleState`, `VALID_TRANSITIONS`, and
`TERMINAL_STATES` in `TransactionLifecycle.entity.ts`.
`TransactionLifecycle.service.ts` enforces `VALID_TRANSITIONS` on every
write — a transition not in this table, or any transition attempted from a
state in `TERMINAL_STATES`, is rejected.

| State | Meaning | Reachable next states |
| --- | --- | --- |
| `intent` | User request received — this is the "approval" end of the map: the user has asked for the action, nothing has been built or signed yet. | `simulating`, `executing`, `pending`, `failed`, `cancelled` |
| `simulating` | Dry-run / fee estimation in progress (Soroban simulation, swap quoting). | `executing`, `failed`, `cancelled` |
| `executing` | Building and signing the transaction. | `submitting`, `confirmed`, `failed`, `cancelled` |
| `pending` | A delayed job has been created and is waiting for its trigger time. | `waiting`, `submitting`, `cancelled`, `failed` |
| `waiting` | Waiting for a fee/congestion condition to clear before submitting. | `submitting`, `cancelled`, `failed` |
| `submitting` | Submitting to the network. | `submitted`, `failed`, `cancelled` |
| `submitted` | Accepted by the network, awaiting ledger close. | `confirmed`, `failed` |
| `confirmed` | **Terminal, success.** Included in a ledger. | — |
| `failed` | **Terminal, failure.** Unrecoverable error. | — |
| `cancelled` | **Terminal, failure.** Explicitly cancelled by the user, from any non-terminal state. | — |

### Per operation-type paths

Not every state above is reachable by every operation type
(`LifecycleOperationType`: `swap`, `soroban`, `delayed_job`) — a given
transaction only ever walks one of these three paths, per the entity file's
own diagram:

- **`swap`**: `intent → simulating → executing → submitting → submitted →
  confirmed`, with `failed` reachable from any step.
- **`soroban`**: `intent → simulating → executing → confirmed`, with
  `failed` reachable from any step. Soroban transactions skip
  `submitting`/`submitted` because simulation + execution already produce a
  result synchronously from the caller's point of view at the RPC layer.
- **`delayed_job`**: `intent → pending → waiting → submitting → submitted →
  confirmed`, with `failed` reachable from any step and `cancelled`
  reachable from any non-terminal state.

## Finality status (post-submission settlement)

Source of truth: `FinalityStatus` in `TransactionLifecycle.entity.ts` and
the state transitions implemented across
`ConfirmationDepthTracker.ts`/`AncestryVerifier.ts`/`ReconciliationService.ts`.
This only applies once `state` has reached `submitted` or `confirmed` — a
transaction still `intent`/`simulating`/etc. has no finality status yet.

| Status | Meaning | Terminal? |
| --- | --- | --- |
| `PENDING` | Transaction not yet observed in any ledger. | No |
| `CONFIRMING` | Observed in a ledger, accumulating confirmation depth. | No |
| `FINAL` | Confirmed with sufficient depth (`FinalityPolicy.confirmationDepthRequired`); this is true settlement. | Yes, success |
| `ORPHANED` | Detected on an orphaned fork and rolled back. | Yes, failure |
| `RECONCILING` | After an orphan, querying the independent reconciliation provider. | No |
| `CONFLICTED` | Primary and reconciliation providers disagree and need a human. | Yes, failure |
| `STALE` | The primary Horizon endpoint stopped advancing — an outage signal, not necessarily a reorg. | Yes, failure |

See `docs/CHAIN_REORG_RESPONSE.md` for the operational procedure for
`ORPHANED`/`RECONCILING`/`CONFLICTED`/`STALE`, including how to tell a real
reorg apart from a stale primary.

## Reading a transaction's current state

Given a `TransactionLifecycle` row, read `state` first to know whether it is
still being built/sent (anything before `submitted`), and only consult
`finalityStatus` once `state` is `submitted` or `confirmed`. A row with
`state = "confirmed"` and `finalityStatus = "CONFIRMING"` has **not**
settled yet in the sense a user-facing "complete" label should imply — it is
included in a ledger but has not yet accumulated enough confirmation depth
to be safe from a reorg. Only `state = "confirmed"` **and**
`finalityStatus = "FINAL"` together mean the transaction has actually
settled.
