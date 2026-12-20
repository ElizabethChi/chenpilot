#1319 [SDK] Write asset cache entries to the configured remote layer
Repo Avatar
gear5labs/chenpilot
Problem
AssetCache accepts remote cache configuration but set() currently writes only to memory and persistent storage.

Acceptance criteria
Write serialized entries using the configured TTL and preserve the existing local-cache result when remote storage fails.
Test disabled, enabled, timeout, and serialization-error paths.
Add focused automated tests for success, failure, and boundary conditions.
Update the owning documentation when behavior or configuration changes.