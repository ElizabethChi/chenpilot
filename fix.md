#1317 [Bot] Prevent sensitive transaction data from entering Discord error logs
Repo Avatar
gear5labs/chenpilot
Problem
Several adapter error paths log exception messages or backend failures, so future errors could include payloads or recipient data.

Acceptance criteria
Define a shared redaction boundary for interaction and backend errors before logging.
Use sentinel secrets in tests and assert they are absent from captured logs and replies.
Add focused automated tests for success, failure, and boundary conditions.
Update the owning documentation when behavior or configuration changes.