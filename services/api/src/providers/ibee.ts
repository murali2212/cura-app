import type { GpuProvider, GpuStartOptions } from './gpu.ts';

/** Public REST API, deliberately fixed to prevent credentials being sent elsewhere. */
const BASE = 'https://api.ibee.ai/v1';
const VM_PATH = '/compute/gpu-vms';
const SAFE_ID = /^[A-Za-z0-9_-]{1,120}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled', 'timed_out']);
const PENDING = new Set(['accepted','running','waiting','compensating']);
type Json = Record<string, unknown>;

export interface IbeeConfig {
  token: string;
  workspaceId: string;
}

export function readIbeeConfig(env: Record<string, string | undefined>): IbeeConfig {
  const token = (env.IBEE_API_TOKEN || '').trim();
  const workspaceId = (env.IBEE_WORKSPACE_ID || '').trim();
  if (!token.startsWith('ibee_prod_key_') || token.length <= 'ibee_prod_key_'.length || /\s/.test(token)) {
    throw new Error('GPU_PROVIDER=ibee requires a valid backend IBEE_API_TOKEN.');
  }
  if (!/^[1-9][0-9]*$/.test(workspaceId)) throw new Error('GPU_PROVIDER=ibee requires a positive IBEE_WORKSPACE_ID.');
  return { token, workspaceId };
}

export interface PilotPlan {
  siteId: string;
  planId: string;
  templateId: string;
  osDistro: string;
  cpu: number;
  ramMb: number;
  gpuModel: string;
  /** Exact catalog + complete chosen HOURLY option from the provider, server-authoritative. */
  billingCatalog: Json;
  vpcId: string;
  subnetId: string;
  sshKeyId: string;
  /** Explicit operator-approved bounds, independent of the prototype customer wallet. */
  hourlyCapMinor: number;
  durationMinutes: number;
  totalCapMinor: number;
  approved: boolean;
}

function object(v: unknown): Json {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Unexpected IBEE response.');
  return v as Json;
}
function checkedId(v: unknown): string {
  if (typeof v !== 'string' || !SAFE_ID.test(v)) throw new Error('Invalid IBEE identifier.');
  return v;
}
function checkedSession(v: string): string {
  if (!SESSION_ID.test(v)) throw new Error('Invalid pilot session identifier.');
  return v;
}
function positiveInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
}
function pilotBody(p: PilotPlan, sessionId: string): Json {
  const key = checkedSession(sessionId);
  if (p.approved !== true) throw new Error('Explicit pilot approval is required.');
  if (![p.cpu, p.ramMb, p.hourlyCapMinor, p.durationMinutes, p.totalCapMinor].every(positiveInt) || p.ramMb < 512 || p.durationMinutes > 60) {
    throw new Error('Pilot limits must be positive whole values, duration at most 60 minutes.');
  }
  for (const v of [p.siteId,p.planId,p.templateId,p.vpcId,p.subnetId,p.sshKeyId]) checkedId(v);
  if (!/^[A-Za-z0-9 ._-]{1,80}$/.test(p.osDistro) || !/^[A-Za-z0-9 ._-]{1,80}$/.test(p.gpuModel)) throw new Error('Invalid pilot plan.');
  const catalog = object(p.billingCatalog);
  const unit = catalog.unit_price_minor;
  // Refuse commitments, monthly terms, non-INR or unknown price; retain all catalog properties.
  if (catalog.billing_interval !== 'HOURLY' || catalog.commitment_period !== 'HOURLY' || catalog.committed !== false ||
      catalog.price_currency !== 'INR' || !positiveInt(unit) || unit > p.hourlyCapMinor ||
      unit > p.totalCapMinor || typeof catalog.sku_id !== 'string' || typeof catalog.sku_code !== 'string') {
    throw new Error('Pilot requires an approved INR, non-committed hourly catalog selection within the budget caps.');
  }
  return {
    name: 'reanderly-pilot-' + key, site_id: p.siteId, plan_id: p.planId, template_id: p.templateId,
    os_distro: p.osDistro, os_type: 'linux', cpu: p.cpu, ram_mb: p.ramMb, gpu_count: 1, gpu_model: p.gpuModel,
    billing_catalog: catalog, vpc_id: p.vpcId, subnet_id: p.subnetId, network_connectivity: 'private',
    vpc_attachment_mode: 'primary', ssh_key_ids: [p.sshKeyId], tags: ['reanderly-pilot', 'session-' + key]
  };
}

export class IbeeHttpError extends Error {
  constructor(readonly status: number) { super('IBEE API returned HTTP ' + status + '.'); }
}
export class IbeeOutcomeUnknown extends Error {
  constructor(message: string) { super(message); }
}

type Fetcher = typeof fetch;
type Accepted = { vmId: string; operationId: string };

/**
 * Server-only transport. Read-only operations can be used for preflight.
 * Create/delete primitives are kept out of HTTP routes until durable guest and
 * cost orchestration exists. No public IP, passwords or credentials in responses.
 */
export class IbeeClient {
  constructor(private config: IbeeConfig, private requestFetch: Fetcher = fetch, private requestTimeoutMs = 15_000) {}
  private async request(method: 'GET' | 'POST' | 'DELETE', path: string, opts?: { body?: string; key?: string; query?: Record<string,string> }): Promise<unknown> {
    const url = new URL(BASE + path);
    url.searchParams.set('workspace_id', this.config.workspaceId);
    for (const [key, value] of Object.entries(opts?.query || {})) url.searchParams.set(key, value);
    const headers: Record<string,string> = { Authorization: 'Bearer ' + this.config.token, Accept: 'application/json' };
    if (opts?.key) headers['X-Idempotency-Key'] = opts.key;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await this.requestFetch(url, { method, headers, body: opts?.body, redirect: 'error', signal: AbortSignal.timeout(this.requestTimeoutMs) });
    if (!response.ok) throw new IbeeHttpError(response.status);
    return response.json();
  }

  /** A minimal read-only check proving workspace access without exposing VM details. */
  async preflight(): Promise<{ reachable: true }> {
    const list = await this.request('GET', VM_PATH, { query: { limit: '1' } });
    if (!Array.isArray(list)) throw new Error('Unexpected IBEE VM-list response.');
    return { reachable: true };
  }
  /** For an operator's read-only catalog discovery (not a capacity reservation or quote lock). */
  async catalog(siteId?: string): Promise<{ plans: Json[]; images: Json[] }> {
    const filter = siteId ? { site_id: checkedId(siteId) } : {};
    const planQuery = { ...filter, vm_type: 'gpu', currency: 'INR', billing_interval: 'HOURLY',
      os_type: 'linux', requires_public_ip: 'false', include_availability: siteId ? 'true' : 'false' } as Record<string,string>;
    const imageQuery = { ...filter, vm_type: 'gpu' } as Record<string,string>;
    const [p, i] = await Promise.all([
      this.request('GET', '/compute/plans', { query: planQuery }),
      this.request('GET', '/compute/images', { query: imageQuery })
    ]);
    const plans = object(p).plans;
    const images = object(i).images;
    if (!Array.isArray(plans) || !Array.isArray(images)) throw new Error('Unexpected IBEE catalog response.');
    return { plans: plans.map(object), images: images.map(object) };
  }
  async getVm(machineId: string): Promise<Json | null> {
    const key = checkedId(machineId);
    try { return object(await this.request('GET', VM_PATH + '/' + key)); }
    catch (e) { if (e instanceof IbeeHttpError && e.status === 404) return null; throw e; }
  }
  async getOperation(operationId: string): Promise<Json> {
    return object(await this.request('GET', '/compute/operations/' + checkedId(operationId)));
  }

  /** Caller must journal plan, session identifier, accepted IDs and cleanup deadline durably.
   * Not called by the app's Run route. Replays only identical body and identical key.
   */
  async createPilotVm(plan: PilotPlan, sessionId: string): Promise<Accepted> {
    // This allowlisted plan is a single Linux GPU, chosen by an operator, never client input.
    const body = JSON.stringify(pilotBody(plan, sessionId));
    const key = 'reanderly-create-' + checkedSession(sessionId);
    // Retry once if transport returned uncertain outcome; never substitute a new key.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = object(await this.request('POST', VM_PATH, { body, key }));
        if (r.status !== 'accepted') throw new Error('Unexpected IBEE acceptance response.');
        return { vmId: checkedId(r.vm_id), operationId: checkedId(r.operation_id) };
      } catch (e) {
        const uncertain = !(e instanceof IbeeHttpError) || e.status >= 500 || e.status === 429;
        if (!uncertain) throw e;
        if (attempt === 1) throw new IbeeOutcomeUnknown('IBEE create outcome is uncertain. Reconcile using the journaled request and key.');
      }
    }
    throw new IbeeOutcomeUnknown('IBEE create outcome is uncertain.');
  }

  async waitOperation(vmId: string, operationId: string, maxPolls = 90, delayMs = 2000): Promise<void> {
    checkedId(vmId);
    checkedId(operationId);
    for (let i = 0; i < maxPolls; i++) {
      const op = await this.getOperation(operationId);
      if (op.vm_id !== vmId || op.operation_id !== operationId) throw new Error('Provider operation identity mismatch.');
      if (op.status === 'succeeded') return;
      const status = String(op.status);
      if (TERMINAL.has(status)) throw new Error('IBEE operation ended without success.');
      if (!PENDING.has(status)) throw new Error('Unknown IBEE operation status.');
      if (i + 1 < maxPolls) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    throw new IbeeOutcomeUnknown('IBEE operation still unresolved. Check its status before another write.');
  }

  /** Confirm the exact session tag before deleting. A timeout is never retried blindly. */
  async deletePilotVm(vmId: string, sessionId: string): Promise<void> {
    const key = checkedId(vmId);
    const session = checkedSession(sessionId);
    const vm = await this.getVm(key);
    if (!vm || vm.status === 'deleted') return;
    const tags = vm.tags;
    if (vm.id !== key || vm.name !== 'reanderly-pilot-' + session || !Array.isArray(tags) ||
       !tags.includes('reanderly-pilot') || !tags.includes('session-' + session) || vm.managed_by) {
      throw new Error('Refused to delete an IBEE VM without matching pilot ownership.');
    }
    if (vm.public_ip) throw new Error('Unexpected public IP. Reconcile networking manually before deleting this VM.');
    if (vm.status === 'deleting') throw new IbeeOutcomeUnknown('Deletion already pending. Check VM and operation status.');
    let r: Json;
    try {
      // This pilot requests private VPC networking only; no reserved IP to retain.
      r = object(await this.request('DELETE', VM_PATH + '/' + key, { key: 'reanderly-delete-' + session }));
    } catch (e) {
      if (e instanceof IbeeHttpError && e.status === 404) return;
      throw new IbeeOutcomeUnknown('IBEE deletion not confirmed. Read status and reconcile manually, do not resubmit.');
    }
    if (r.status !== 'accepted' || r.vm_id !== key) throw new IbeeOutcomeUnknown('IBEE deletion outcome is uncertain.');
    await this.waitOperation(key, checkedId(r.operation_id));
    const final = await this.getVm(key);
    if (final && final.status !== 'deleted') throw new IbeeOutcomeUnknown('IBEE deletion completed but VM removal was not confirmed.');
  }
}

export class IbeeGpuProvider implements GpuProvider {
  readonly name = 'ibee';
  readonly simulated = false;
  readonly supportsRender = false;
  // VM power-on does not mean a desktop can be securely streamed; do not spend until these exist.
  readonly launchBlockReason = 'IBEE application launch is blocked until an approved GPU image, secure remote desktop, persistent project sync and provider cost/cleanup controls are verified.';
  constructor(private client: IbeeClient) {}
  preflight() { return this.client.preflight(); }
  async start(_options: GpuStartOptions): Promise<{ machineId: string; gpu: string; region: string }> {
    throw new Error(this.launchBlockReason);
  }
  async stop(machineId: string, sessionId?: string) {
    if (!sessionId) throw new Error('A persisted session identifier is required for safe IBEE cleanup.');
    await this.client.deletePilotVm(machineId, sessionId);
  }
  async renderFrame() { return { ok: false, error: 'Live render worker is not configured.' }; }
}
