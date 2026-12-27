# IBEE GPU: restricted pilot groundwork

**Current status:** Mock GPU is explicitly a simulation. IBEE backend REST transport and read-only account/catalog checks have been implemented and tested using injected responses. The real application's Run route deliberately returns `provider_not_ready` before any billable operation. No live resource was provisioned in development.

## Configuration

Configure provider secrets on the **backend only**, never Vite environment variables, desktop storage, screenshots, GitHub or chat.

- `GPU_PROVIDER=mock`: simulated session and frame processing, local demo only.
- `GPU_PROVIDER=ibee`: restricted IBEE integration; no mock fallback.
- `IBEE_API_TOKEN`: token issued by IBEE for the pilot workspace. Start with a token scoped to `vm.read`. Never configure `vm.write` until the operator-approved provisioning pilot exists.
- `IBEE_WORKSPACE_ID`: positive numeric workspace identifier.
- Optional `IBEE_SITE_ID`: exact site identifier for read-only placement discovery.

On an authorized backend with an appropriate token, run the read-only tool from repository root using Node 22+:

```sh
node --env-file-if-exists=.env --import tsx services/api/scripts/ibee-preflight.ts
```

The tool requests the GPU VM list (one record, not returned to the console), GPU hourly plans and GPU-compatible image catalog. The site filter enables advisory availability checks; these do not reserve capacity. Output includes selected catalog fields only, not credentials, VM addresses or complete provider payloads. It performs no writes and must be run in the owner's environment. Credential absence, invalid workspace, denied API, or an unavailable service are errors, not fake readiness.

## Before enabling a paid application pilot

1. Confirm actual site, verified plan and image IDs, license, capacity, operating system and full server-authoritative billing catalog including complete selected term. Historical planning discussed Windows GPU desktops, but the current public create API's GPU OS enum is **Linux**. Get account-specific confirmation from IBEE before planning a Windows/Resolve workflow. A Linux Blender pilot is a potential option; Blender version, GPU drivers, app launcher and image must be verified.
2. Confirm INR provider hourly term, minimum charges and whether stopping a VM actually ends charges; reserve budget for creation/deletion, taxes, disk and bandwidth beyond the base hourly estimate. Approve a capped pilot (one VM, one allowed user, one app, predetermined plan and time). Do not substitute old placeholder app rates for provider quotes.
3. Provision isolated private VPC/subnet, per-machine short-lived SSH/access, secure gateway, tenant firewall, authenticated readiness probe for the actual application, and separate durable project sync verified after stop. Do not expose RDP/VNC/SSH/Sunshine admin ports to the internet.
4. Authenticate and authorize at the backend, ensure the real payment/entitlement is legitimate and segregated from demo balance, persist session intent, exact create payload, idempotency key, accepted VM/operation IDs, lease expiry and deletion status atomically. Add a durable provider-side cost guard and independent cleanup/reconciliation alert (an in-process timer cannot bound provider costs if the API loses connectivity).
5. The transport includes private Linux GPU create, operation polling, get VM and tagged deletion primitives. They are **not wired to the application Run button**. The create primitive validates local operator approval, one GPU, no monthly/committed term, INR hourly price within provided caps and duration at most 60 minutes; these checks are not an independent provider cost guarantee. No environment toggle bypasses missing guest readiness and cleanup.
6. After checks, implement the remaining orchestration in a reviewable branch and only then use a scoped write token in the pilot workspace. Persist all resources for reconciliation, never retry a delete after an uncertain response: query operation and VM status first. Verify all VM/network/disk/bandwidth charges in the provider account before declaring cleanup complete. Provider power state is not proof of application readiness.
7. Demonstrate actual user-facing streaming, real project save and reopen, user cancel/reconnect, duplicate-run prevention, cleanup verification, and accounting before enabling public paid launch.

## API contract and lifecycle

- Read: `GET /v1/compute/gpu-vms?workspace_id=...`, `/compute/plans`, `/compute/images`, and `/compute/gpu-vms/{vm_id}`.
- Create: `POST /v1/compute/gpu-vms` returns an asynchronous operation and VM identifier, not a launched desktop. Retry an uncertain create with the exact same body and idempotency key only.
- Poll `GET /v1/compute/operations/{operation_id}` to terminal completion. Verify identity and actual VM/application readiness independently.
- Delete only matching Reanderly pilot-tagged VM, and verify terminal operation success plus absence/deleted VM status. A lost delete reply requires read/reconciliation rather than blind repetition.
- The app persists `starting`, `running`, `stopping`, `cleanup_pending`, and `stopped`. The customer is not marked stopped when release fails; a new run is blocked, and account erasure must wait for reconciliation. Simulated cleanup may be retried; uncertain live cleanup needs operator review.
- Real app launch and live rendering remain disabled. The prototype's simulated meter and frame loop never run for the IBEE real provider.

### Verified public references (27 December 2026)

- [GPU create](https://ibee.ai/docs/api-reference/gpu-vms/create-gpu-vm)
- [GPU read](https://ibee.ai/docs/api-reference/gpu-vms/get-gpu-vm)
- [GPU list](https://ibee.ai/docs/api-reference/gpu-vms/list-gpu-vms)
- [GPU delete](https://ibee.ai/docs/api-reference/gpu-vms/delete-gpu-vm)
- [Asynchronous operation polling](https://ibee.ai/docs/api-reference/cloud-vms/get-compute-operation)
- [Compute plans](https://ibee.ai/docs/api-reference/compute-catalog/list-compute-plans)
- [Compute images](https://ibee.ai/docs/api-reference/compute-catalog/list-compute-images)
