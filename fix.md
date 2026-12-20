#1318 [SDK] Implement remote reads in the asset intelligence cache
Repo Avatar
gear5labs/chenpilot
Problem
AssetCache documents L1, L2, and L3 reads, but the configured remote cache layer is currently a TODO.

Acceptance criteria
Read a remote entry after memory and persistent misses and promote valid results into configured local layers.
Test remote miss, hit, expiration, malformed entry, and unavailable-provider behavior.
Add focused automated tests for success, failure, and boundary conditions.
Update the owning documentation when behavior or configuration changes.