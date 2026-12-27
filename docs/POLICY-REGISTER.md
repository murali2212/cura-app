# Reanderly: demo policy register (internal draft)

**Version:** 2026-12-27-draft-1
**Approved for publication:** No.
**Scope:** Controlled engineering demo, not a public customer contract or legal compliance certification.

The policy source is `services/api/src/policies.ts`. The public-to-demo-client `GET /policies` endpoint is designed to return the version, status, draft documents, operator placeholders, and launch blockers. It is not a sufficient public OAuth brand homepage. `PolicyDisclosure` exposes the documents without signing in and, for signed-in users in Settings → Privacy & data, allows a distinct demo acknowledgement. The privacy notice has been corrected in both English and Hindi, including removal of unsupported India-only data location, named vendor, encryption, logging, retention duration, and escalation assurances. Hindi text is still pending native-speaker and legal review.

## Documents implemented

| Document | Release review before approval |
|---|---|
| Terms of Service | Operator, customer eligibility, access and account rules, service scope, user IP, suspension/termination, risk/remedy allocation, governing law and disputes |
| Privacy policy / notice | Full data inventory (identity, GPU/session data, storage/files, billing and support); purposes, processor roles and actual regions; transfer and security controls; retention, rights, complaints and notice language |
| Acceptable Use | Prohibited workloads, abuse reporting, enforcement and appeal; ensure actual technical limits match stated policy |
| Billing, payment, cancellation, refund | Currency, taxes, compute/idle/provisioning/storage/egress meters, quote validity, failure and refund conditions, reconciliation and customer support |
| Retention, export, account deletion | Deletion workflow, independent copies, provider/backup deletion, retention by category and legal exceptions |
| Service availability and support | Real hours/contacts, maintenance and availability measurement, incidents, remedies; no invented SLA |
| Licensing and third-party services | Approved software images, OS/GPU/app licenses, commercial hosting and streaming rights, applicable open-source notices, subprocessor terms |
| Cookies, local storage and analytics | Deployed clients, essential state versus optional tracking, purposes, tools/purposes, user choices and actual retention |
| Security disclosure and abuse reporting | Monitored channel, access controls, reporting/triage processes, operational and incident-response evidence |

## Versioned demo acknowledgement contract

- `GET /policies` is unauthenticated. The version is server controlled. Draft metadata cannot be upgraded by a client or environment setting.
- Authenticated `GET /policies/acknowledgements` returns only the caller's acknowledgement history as `{ records }`.
- Authenticated `POST /policies/acknowledgements` accepts `{ version: string, acknowledged: true }`. The server sets user ID, timestamp, record ID and kind (`demo_acknowledgement`). The helper rejects invalid or stale versions with 400/409; existing same-version acknowledgements return the same immutable record and do not append duplicates. Do not treat this as Terms acceptance or privacy consent. The existing append-only service/optional consent mechanism is separate.
- Keep historical records; add acknowledgements to data export and erase or pseudonymize on account deletion according to legally approved retention. A test acknowledgement must never become a binding approved Terms acceptance, even after a later version is approved. Approved Terms will require separate explicit acceptance and a new versioned history.
- Test the unauthenticated read, authenticated write, user isolation, stale versions, history persistence and erase/export before relying on this mechanism.

## Legal / operational approval gates

1. Confirm legal operator name, address, verified support/grievance contact, jurisdiction(s), intended age policy, translations, and domain ownership.
2. Inventory actual OAuth, GPU, object storage, database, email, billing and monitoring providers, data flows, transfer regions and subprocessors; review contracts and processor obligations.
3. Validate deletion (including backup and provider cleanup), idle termination, pricing, taxes and consumer/payment/refund obligations with qualified advisers. Validate commercial app/OS licensing rights.
4. Obtain a reviewed final copy of every public document from qualified legal counsel. Verify obligations against applicable Indian law, timing of phased commencement, business structure and jurisdictions. Neither code nor this register establishes compliance.
5. Publish terms/privacy and a description of the service on the operator's verified public domain before production Google OAuth setup; make public documents accessible without sign-in. Configure verified contacts.
6. New approved policy version and separate explicit acceptance are mandatory before public service. Do not set an environment override to treat the demo draft as approved. Store approvals and version history with release evidence. Keep this draft's acknowledgements as draft acknowledgements only.
7. Review the data-handling implementation itself: no sensitive data should be submitted to the prototype; no live purchases, no production customer files, and no paid VM allocations without separate authorization, cost cap and clean-up plan.

## Official references checked for planning

- Google OAuth 2.0 Policies, public production homepage, verified domain, Terms of Service and privacy policy links: https://developers.google.com/identity/protocols/oauth2/policies
- India DPDP Act commencement notification (13 November 2025), G.S.R. 843(E); staged commencement rather than assumption all provisions are currently effective: https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf
- India DPDP Rules notification (13 November 2025), G.S.R. 846(E), distinct rule-effective dates and itemized notice requirements: https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf

These sources are not a complete list of potentially applicable laws or licensing obligations. Public launch requires operator-specific review.
