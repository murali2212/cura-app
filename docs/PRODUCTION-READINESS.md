# Release scope and gate evidence

The candidate is for an isolated Reanderly demo. The API binds to loopback and reports its provider modes and public launch status through `/health`.

| Surface | User action and backing service | Release dependency |
| --- | --- | --- |
| Sign-in and policies | Onboarding loads auth options, the notice and draft policies before sign-in. Google uses a browser callback and a separate poll credential. Desktop session persistence uses Windows protected storage. | Verified test OAuth client, two scoped accounts, successful, cancelled and expired flows, approved policy and notice versions. |
| Run and stop | Home and Project send a scoped Run request to `/sessions`. The mock adapter simulates allocation, stop, recovery and charging. The IBEE adapter returns an unavailable result for launch. | Approved placement, app image and commercial licenses, authenticated desktop transport, server metering and verified provider deletion. |
| Projects and Drive | Project CRUD and version rows write metadata. Drive reads and writes files against user-scoped local or configured S3 storage. Project versions record metadata. | Guest project sync, output retrieval, versioned files, resumable transfer, enforced quotas, deployed storage checks and release-grade deletion. |
| Catalog | Blender and Resolve are available in simulation. Hardware, rate and region shown by the mock are examples. Unreal, Maya, Houdini and Cinema 4D remain planned or unavailable. | Verified hardware, region, application versions, supported apps, entitlements and actual prices from an approved provider account. |
| Renders | Queue rows show simulated progress and test credit usage. A completed simulation produces no output file. | Render worker integration with a supported image, authenticated input/output transfer, durable work queue and recoverable stop. |
| Wallet | Mock transactions use test credits. Cashfree sandbox creates a durable intent before checkout and reconciles exact test amounts using provider read-back. Live sales are disabled. | Approved sandbox end-to-end evidence, then merchant approval, verified event and refund lifecycle, exact ledger reconciliation and real tax and billing rules if in scope. |
| Privacy and support | Settings exposes draft acknowledgements, consent controls, metadata export and local account erasure. Deletion pauses new account operations and lets in-flight requests settle before removing files. Complaint and OTP delivery currently uses a local outbox. | Reviewed business and contact details, complete data inventory, deployed notice and retention, verifiable provider and backup erasure, actual support and incident delivery. |
| Operations | SQLite snapshots support local migration, concurrent-write detection and metadata backup. The API and renderer compile independently and Windows CI runs an Electron smoke. | Inventory and rollback rehearsal for hosted storage, signed installer and upgrade, HTTPS staging, alerts, incident ownership, rate/load targets and real deployment recovery. |

## Release authority

- G1 development checks cover the API and renderer from a clean checkout. Signed installation, update and uninstall require release packaging and a signing identity.
- G2 requires live Google identity, durable account lifecycle and approved data handling. Run local recovery and provider checks independently.
- G3 requires authorized IBEE access, cost and time caps, guest readiness, project upload and saved render retrieval, reconnect and verified resource termination. Keep launch unavailable in real-provider mode until all are demonstrated.
- G4 requires authorized Cashfree sandbox reconciliation and owner approval of final policies. A live merchant needs separate approval and controlled live verification.
- G5 requires exact-head CI, signed Windows artifacts, staging and operational drills before release signoff.

Use the recovery commands in [Windows demo setup](DEMO-SETUP.md). Configure provider credentials through the names in the repository environment template. The IBEE preflight uses a read-only token and workspace ID. No cloud provisioning is required to run the local checks.
