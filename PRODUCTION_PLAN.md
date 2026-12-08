# Cura production plan

Written 2026-12-08. This is the path from today's build to paying users.

## Where we are today

- **The app works, but the cloud is mocked.** GPU machines (`MockGpuProvider`),
  payments (`MockPayments`), and email (`OutboxEmail`) are all simulated. The
  Cloud Drive runs on local disk, or on S3 with `STORAGE=s3`.
- **Accounts and data** live in a local JSON file, with one machine and no real sign-in.
- **DPDP compliance is built:** under-18s are blocked, consent is recorded per
  purpose, there are notices in English and Hindi, plus export, nominee,
  complaints, an inactivity sweep, a breach script and erasure. **A lawyer has not
  reviewed it yet.**
- **`brand.json` still has placeholders** for the company name, address, support
  email and grievance officer.
- **The GitHub repo is public.**
- **Not built yet:** the Windows GPU image and node agent, the stream client,
  Cloud Drive as a real drive letter, hosted database and sign-in, Razorpay, SES,
  and the signed installer.

## The product: two cloud streams

1. **Cloud Windows GPU machine.** Blender and DaVinci Resolve run on a cloud
   NVIDIA L4. Each app opens as its own window on the user's PC. Billing is per
   minute in paise, and the machine stops automatically at ₹0, after 20 minutes idle,
   at the spending limit, or after 5 minutes offline.
2. **Streamed cloud drive.** Files stay in the cloud. Nothing downloads in full:
   parts are fetched when opened, and edits sync back constantly. Users with a
   strong laptop mount it as a drive letter and edit in their own apps. Others
   edit on the cloud machine, which mounts the same drive.

Both streams share one account, one wallet and one drive.

## Phases

Each phase ends with something Murali can see working in the app.

### Phase 0: Lock things down (this week, no cost)

- [ ] Make the GitHub repo **private**.
- [ ] Fill `brand.json` with the real company name, address, support email and grievance officer.
- [ ] Decide on a company structure (sole proprietor, LLP or Pvt Ltd) because
      Razorpay KYC, GST and the privacy notice all need it.
- [ ] Buy the domain and set up `support@` and `grievance@` mailboxes.

### Phase 1: Real backend on AWS (free tier, Mumbai `ap-south-1`)

- [ ] Hosted database and real sign-in (for example Postgres on RDS free tier
      or Supabase in Mumbai), replacing the local JSON store. Keep consent
      records append-only.
- [ ] Deploy the API on a small EC2 instance or Lightsail, with HTTPS and secrets in AWS
      Secrets Manager or `.env` on the server (never in git).
- [ ] Amazon SES for sign-in codes and receipts (verify the domain and request
      to leave the sandbox).
- [ ] Logs, uptime alerts and daily database backups.
- **Done when:** a new user can sign up with a real email from a second PC.

### Phase 2: Streamed cloud drive (stream 2)

- [ ] S3 bucket in `ap-south-1` with versioning on, so edits can be undone.
- [ ] Windows drive letter using WinFsp + rclone (VFS cache mode `full`, so files
      stream in parts and write back on save).
- [ ] Sync rules: upload on every save, show sync state per file, warn about
      conflicts and keep both copies rather than overwriting.
- [ ] Per-user quota and storage billing in paise.
- [ ] Test with real Resolve and Blender projects over a normal Indian home
      connection.
- **Done when:** Murali opens a 10 GB Resolve project from the drive on his own
  laptop without downloading it first.

### Phase 3: Cloud Windows GPU machine (stream 1)

- [ ] Get IBEE pricing, a test machine with no commitment, and their API docs. If IBEE
      falls through, use E2E Networks (L4) or AWS Mumbai g4dn as fallbacks.
- [ ] Build the Windows GPU image with the NVIDIA driver, Blender, DaVinci Resolve, the
      drive mount and the node agent. Check Resolve licensing (free versus Studio).
- [ ] Node agent: reports health and idle time, with a dead-man lease so a lost machine
      shuts itself down.
- [ ] Write the `GpuProvider` adapter, which must really release the machine on `stop`.
- [ ] Stream client (for example a Moonlight/Sunshine-style protocol) so each
      cloud app opens as its own window.
- [ ] Measure latency from 3 or 4 Indian cities before launch.
- **Done when:** Murali starts a machine, edits in Resolve, closes it and sees
  the right charge, and the provider dashboard shows the machine as gone.

### Phase 4: Real money

- [ ] Razorpay account (needs the company and KYC from Phase 0).
- [ ] Razorpay adapter: create orders and verify webhook signatures. Credit only through
      `applyPayment`, as today.
- [ ] GST invoices for every top-up.
- [ ] Remove every "Simulated" label only after its real provider is live.
- **Done when:** a ₹10 test top-up shows up in the wallet and in Razorpay.

### Phase 5: Legal sign-off

- [ ] Lawyer review of the privacy notice, terms, refund policy and DPDP flows.
- [ ] Native speaker or lawyer check of the Hindi notice.
- [ ] Data processing agreements with AWS, IBEE, Razorpay and the database host.
- [ ] Final call on under-18s (see open decisions).
- **Done when:** the lawyer signs off in writing.

### Phase 6: Ship

- [ ] Signed Windows installer and auto-update.
- [ ] Closed beta with 10 to 20 creators and a few credits each.
- [ ] Support process: reply to complaints within 30 days, and send breach reports within 72 hours
      (the scripts already exist).
- [ ] Public launch.

## Open decisions (Murali)

| Decision | Options | Recommendation |
|---|---|---|
| Under-18s | Keep blocking, or allow with verifiable parental consent | **Keep blocking for launch.** Parental consent under DPDP needs verification and extra legal work. Revisit after launch. |
| Lawyer | Which firm and when | Book them during Phase 1 so the review is done before payments go live. |
| GPU provider | IBEE, E2E or AWS g4dn | IBEE if pricing and API work out; otherwise E2E. |
| Resolve edition | Free or Studio | Decide after checking licence terms for cloud machines. |
| Company structure | Proprietor, LLP or Pvt Ltd | Ask a CA; this blocks Razorpay and the legal pages. |

## Rules that stay true the whole way

- Money is integer paise. Never use floats.
- Providers stay behind `services/api/src/providers/`.
- Personal data and files stay in India.
- No fake success. Anything mocked is labelled "Simulated".
- Never commit `.env` or `services/api/data/`.
