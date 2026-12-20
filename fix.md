#1320 [SDK] Propagate asset invalidation to the remote cache
Repo Avatar
gear5labs/chenpilot
Problem
AssetCache invalidates local entries but leaves the remote invalidation TODO in place, allowing stale remote data to be reloaded.

Acceptance criteria
Invalidate one data-type key and all asset keys consistently across configured cache layers.
Test partial provider failure and ensure the result reports or records incomplete invalidation.
Add focused automated tests for success, failure, and boundary conditions.
Update the owning documentation when behavior or configuration changes.