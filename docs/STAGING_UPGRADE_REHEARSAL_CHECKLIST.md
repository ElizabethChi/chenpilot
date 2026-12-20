# Staging-Ledger Rehearsal Checklist for Upgrades

A repeatable, pre-flight rehearsal of a `core_vault` upgrade on testnet
(or any staging deployment pinned to a non-mainnet network), run before the
real timelocked upgrade described in
`docs/CONTRACT_DEPLOYMENT_RUNBOOK.md`. The runbook covers the production
upgrade itself; this checklist exists so the first time `propose_upgrade` /
`apply_upgrade` actually run against a given WASM hash is not on mainnet.

Every precondition and state check below names the exact contract behavior
it is standing in for. If any of these facts have changed since this was
written, trust the source file over this doc and update both this checklist
and the runbook's fact table.

## 0 — Preconditions

- [ ] You have the `UpgradeAdmin` address's keypair for the **staging**
      deployment only. `propose_upgrade` and `cancel_upgrade` both call
      `require_upgrade_admin` (`contracts/core_vault/src/lib.rs`) — a
      rehearsal run by any other address will fail at the first step, which
      is the correct behavior to also rehearse once (see 3.4).
- [ ] The candidate WASM has already passed `cargo test` /
      `cargo build --target wasm32v1-none` for `core_vault` and the workspace
      members it depends on. This checklist rehearses the **upgrade
      procedure**, not contract correctness — do not use it as a substitute
      for the contract's own test suite.
- [ ] You know the staging deployment's current `core_vault` contract ID and
      have `scripts/manifest-cli.ts` (or your usual deployment tooling)
      pointed at the staging manifest, not production. `manifest-cli.ts`
      rejects any network value other than `"testnet"` or `"mainnet"`
      (see the runbook's fact table) — confirm which one your staging
      manifest declares before proceeding, so a rehearsal cannot be pointed
      at mainnet by a stale manifest file.
- [ ] Nobody else is mid-way through a deposit/withdraw flow against this
      staging deployment that the rehearsal would interrupt (see 2.2).

## 1 — Capture the pre-upgrade baseline

Record these before calling `propose_upgrade`, so Step 4 has something to
diff against:

- [ ] Current contract WASM hash of the staging deployment (so you can
      confirm which build is actually live before and after).
- [ ] `is_upgrade_mode()` returns `false`. If it returns `true`, a previous
      rehearsal's upgrade is still pending or wasn't cleanly cancelled —
      resolve that first (call `cancel_upgrade`, or let its timelock finish
      and call `apply_upgrade`) rather than layering a new rehearsal on top.
- [ ] A snapshot of whatever vault state you intend to verify is preserved
      across the upgrade (balances, backend status, pause state) — read
      directly from the deployed contract's view functions, not from your
      own application's cache, so the check is against the chain's own
      state.

## 2 — Propose the upgrade and verify the timelock

- [ ] Call `propose_upgrade(new_wasm_hash)` with the staging `UpgradeAdmin`
      key. Confirm it emits `upg_prop` (`EVT_UPG_PROP` in
      `contracts/core_vault/src/lib.rs`) and that `is_upgrade_mode()` now
      returns `true`.
- [ ] Record the unlock ledger: `propose_upgrade` sets it to
      `env.ledger().sequence() + TIMELOCK_LEDGERS`, where
      `TIMELOCK_LEDGERS = 720` (about one hour at Stellar's ~5-second ledger
      close time — same constant the production runbook's fact table
      checks). Staging rehearsals do not get a shorter timelock; budget the
      real wait, or use a staging deployment built from a fork of the
      contract with a reduced constant **that is never deployed to
      production**.
- [ ] **2.1 — Confirm upgrade mode actually restricts state changes.**
      While `is_upgrade_mode()` is `true`, attempt (and expect to fail,
      citing `FailureReason::UpgradeMode`) each of:
  - [ ] `deposit` (gated by `require_not_upgrade_mode` right after
        `user.require_auth()` in `deposit`).
  - [ ] `transfer_admin`.
  - [ ] `set_unified_auth`.
      If any of these **succeed** while upgrade mode is active, stop the
      rehearsal and treat it as a regression against
      `docs/CONTRACT_DEPLOYMENT_RUNBOOK.md`'s documented upgrade-scope
      guarantee — do not proceed to apply the upgrade.
- [ ] **2.2 — Confirm withdrawal behavior matches your expectations for a
      live upgrade window.** `require_not_upgrade_mode` is called in
      `deposit`, but check the current source for which functions gate
      withdrawals in your checked-out revision before assuming they do or
      don't block during the timelock — this checklist intentionally does
      not assert a specific answer here, since it is the one behavior most
      likely to change between contract revisions and most costly to get
      wrong on mainnet.

## 3 — Rehearse the rollback path

Before letting the timelock expire, rehearse cancellation at least once —
this is the path you actually want to be confident in under real incident
pressure:

- [ ] **3.1** Call `cancel_upgrade` with the `UpgradeAdmin` key. Confirm it
      emits `upg_cncl` (`EVT_UPG_CNCL`) and `is_upgrade_mode()` returns to
      `false`.
- [ ] **3.2** Confirm the functions blocked in 2.1 now succeed again.
- [ ] **3.3** Re-propose the upgrade (repeat Step 2) so the rehearsal can
      continue to the apply step below — `cancel_upgrade` clears
      `PendingUpgrade` entirely, it does not pause it.
- [ ] **3.4** With a **non**-`UpgradeAdmin` key, attempt `cancel_upgrade`
      (or `propose_upgrade`) and confirm it is rejected. `require_upgrade_admin`
      is the only authorization check on either call — rehearsing its
      failure path once establishes that an attacker with Deposit/Withdraw
      access alone cannot touch the upgrade state.

## 4 — Let the timelock expire and apply

- [ ] Wait until `env.ledger().sequence()` reaches the unlock ledger
      recorded in Step 2 (poll `is_upgrade_mode()`/your indexer's ledger
      height rather than guessing from wall-clock time — ledger close time
      varies).
- [ ] Call `apply_upgrade`. Per its doc comment, this has **no caller
      authorization** — anyone can call it once the timelock has passed, as
      long as `UnifiedAuth` is configured (`Self::get_unified_auth_internal`
      is called first and will fail otherwise). Rehearse this by calling it
      from an address that is **not** the `UpgradeAdmin`, to confirm that
      permissionless-after-timelock behavior matches the runbook's
      documented authorization model before you rely on it in production
      (e.g. to let a CI job or a second operator apply the upgrade without
      needing the admin key online).
- [ ] Confirm it emits `upg_done` (`EVT_UPG_DONE`) with the proposed WASM
      hash, `is_upgrade_mode()` returns to `false`, and `PendingUpgrade` is
      cleared.

## 5 — Verify post-upgrade state

- [ ] Confirm the deployed contract's WASM hash now matches the one you
      proposed (not just that `apply_upgrade` didn't error).
- [ ] Diff the vault state captured in Step 1 against the post-upgrade
      state: balances, backend status, and pause state must be byte-for-byte
      identical unless the new WASM's migration logic is specifically
      intended to change them — `update_current_contract_wasm` replaces code
      only, not storage, so an unexpected state diff here means the new
      contract is reading or interpreting existing storage differently than
      the old one did, which is exactly the class of bug a mainnet-only
      first run would otherwise catch in production.
- [ ] Confirm every function blocked in 2.1 now succeeds again (upgrade mode
      exited cleanly).

## 6 — Record the rehearsal

Record, alongside the WASM hash rehearsed: which steps above passed, any
step whose actual behavior disagreed with this checklist's description (and
whether that disagreement means the checklist or the contract needs
updating), and the ledger sequences for propose/apply so the real timelock
wait on mainnet can be estimated from this rehearsal's timing.
