# Connecting real providers

**Updated demo configuration:** see [DEMO-SETUP.md](DEMO-SETUP.md), [GOOGLE_AUTH.md](GOOGLE_AUTH.md), [IBEE-PILOT.md](IBEE-PILOT.md) and [POLICY-REGISTER.md](POLICY-REGISTER.md). The table below is historical planning, not current provider or legal status.

Everything that touches money, machines or email sits behind an interface in
`services/api/src/providers/`. Today each one has a mock. To go live, write an
adapter for the real service and pick it in `services/api/src/index.ts`. Routes
never call a cloud SDK directly.

Put every key in `.env` on the machine that runs the API. Never paste keys into
chat, code or commits.

| What | Interface | Mock today | Planned real one | What you need first |
|---|---|---|---|---|
| GPU machines | `GpuProvider` (`gpu.ts`) | `MockGpuProvider`, label "NVIDIA L4 · 24 GB (simulated)" | IBEE Windows L4 (first choice), AWS Mumbai g4dn (fallback) | IBEE pricing, a no-commitment test machine and their API docs |
| Cloud Drive | `StorageProvider` (`storage.ts`) | Local disk under `services/api/data/drive` | AWS S3 `ap-south-1` (already works with `STORAGE=s3`), or IBEE object storage via `S3_ENDPOINT` | A bucket in Mumbai and keys from `aws configure` |
| Payments | `PaymentProvider` (`payments.ts`) | `MockPayments`: signed events, "Simulate success / failure" | Razorpay orders + webhook | Razorpay account (KYC), key id/secret and webhook secret |
| Email | `EmailProvider` (`email.ts`) | `OutboxEmail`: writes to `services/api/data/outbox.log` | Amazon SES, Mumbai | Verified sending domain, SES out of sandbox |

## Rules every adapter must keep

- **Money:** integer paise only. Credit a payment only after the provider's
  signature checks out, only once per payment id, and only for the exact
  ordered amount (`applyPayment` in `app.ts` already does this; the adapter
  only has to verify signatures and create orders).
- **Never show a fake success.** While anything is mocked, the UI labels it
  "Simulated".
- **India only:** personal data and files stay in Indian regions
  (`ap-south-1`/`ap-south-2` on AWS). `makeS3Storage` warns when the region is
  outside India.
- **Machines must be stoppable:** `GpuProvider.stop` must really release the
  machine, because billing stops when the session stops. Sessions stop at ₹0,
  after 20 min idle, at the project limit and after 5 min without a heartbeat.
- **Show the real GPU name** in the provider's `label`.

## Still to build (not in this repo yet)

These existed only as plans in the old A:\cura-app build and need rebuilding
once a real GPU provider is chosen:

1. Windows GPU image with Blender + Resolve and a small node agent that reports
   health and idle time, with a dead-man lease so a lost machine shuts down.
2. Stream client so each cloud app opens as its own native window on the PC.
3. Cloud Drive as a real drive letter on Windows (WinFsp + rclone).
4. Hosted database and sign-in (e.g. Supabase in Mumbai) instead of the local
   JSON file.
5. Signed Windows installer.

## Operator scripts

```bash
# Tell affected users about a personal-data breach and draft the Data Protection Board report (72 h)
npm run breach -w services/api -- "What happened" all

# List open privacy complaints, or answer one (reply due within 30 days)
npm run grievances -w services/api
npm run grievances -w services/api -- CUR-1001 "Your reply"
```
