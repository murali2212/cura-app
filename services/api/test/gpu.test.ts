import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Engine, LaunchError } from '../src/engine.ts';
import { IbeeClient, IbeeGpuProvider, IbeeOutcomeUnknown, readIbeeConfig, type PilotPlan } from '../src/providers/ibee.ts';
import { makeGpuProvider, MockGpuProvider, type GpuStartOptions } from '../src/providers/gpu.ts';
import { Store } from '../src/store.ts';

const config = readIbeeConfig({ IBEE_API_TOKEN: 'ibee_prod_key_example-not-a-secret', IBEE_WORKSPACE_ID: '42' });
const sessionKey = 'example-session';
const plan: PilotPlan = {
  siteId: 'site_1', planId: 'plan_1', templateId: 'template_1', osDistro: 'ubuntu',
  cpu: 8, ramMb: 32768, gpuModel: 'L4', vpcId: 'private_vpc', subnetId: 'private_subnet', sshKeyId: 'test_ssh_key',
  billingCatalog: { sku_id: 'sku_1', sku_code: 'sku_code', billing_interval: 'HOURLY', commitment_period: 'HOURLY', committed: false, price_currency: 'INR', unit_price_minor: 1000, extra_term: 'preserved' },
  approved: true, hourlyCapMinor: 1500, totalCapMinor: 1500, durationMinutes: 30
};
const acceptance = { vm_id: 'vm_1', operation_id: 'op_1', status: 'accepted' };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const authedVm = { id: 'vm_1', name: 'reanderly-pilot-' + sessionKey, status: 'running', tags: ['reanderly-pilot', 'session-' + sessionKey], public_ip: null };

describe('IBEE transport (injected fetch only)', () => {
  it('fails closed on an absent or unknown configuration', () => {
    assert.throws(() => makeGpuProvider('bad-provider'), /Unknown GPU_PROVIDER/);
    assert.throws(() => readIbeeConfig({ IBEE_WORKSPACE_ID: '42' }), /IBEE_API_TOKEN/);
    assert.throws(() => readIbeeConfig({ IBEE_API_TOKEN: config.token, IBEE_WORKSPACE_ID: '0' }), /IBEE_WORKSPACE_ID/);
  });

  it('checks the configured workspace read-only, without returning provider details', async () => {
    const client = new IbeeClient(config, async (url, init) => {
      assert.equal(String(url), 'https://api.ibee.ai/v1/compute/gpu-vms?workspace_id=42&limit=1');
      assert.equal(init?.method, 'GET');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + config.token);
      assert.equal(init?.redirect, 'error');
      return json([{ id: 'private-vm', public_ip: 'ignored' }]);
    });
    assert.deepEqual(await client.preflight(), { reachable: true });
  });

  it('retries an uncertain create only with the exact same body and idempotency key', async () => {
    const calls: Array<{ key: string | null; body: BodyInit | null | undefined }> = [];
    const client = new IbeeClient(config, async (url, init) => {
      assert.equal(String(url), 'https://api.ibee.ai/v1/compute/gpu-vms?workspace_id=42');
      assert.equal(init?.method, 'POST');
      calls.push({ key: new Headers(init.headers).get('x-idempotency-key'), body: init.body });
      if (calls.length === 1) throw new Error('network timeout');
      return json(acceptance, 202);
    });
    assert.deepEqual(await client.createPilotVm(plan, sessionKey), { vmId: 'vm_1', operationId: 'op_1' });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], calls[1]);
    assert.equal(calls[0].key, 'reanderly-create-' + sessionKey);
    const sent = JSON.parse(String(calls[0].body));
    assert.equal(sent.network_connectivity, 'private');
    assert.equal(sent.os_type, 'linux');
    assert.equal(sent.gpu_count, 1);
    assert.deepEqual(sent.billing_catalog, plan.billingCatalog);
    assert.ok(!('reserved_public_ip_id' in sent));
  });

  it('does not issue a write for unapproved, expensive, monthly or long pilots', async () => {
    let calls = 0;
    const client = new IbeeClient(config, async () => { calls++; return json(acceptance, 202); });
    for (const suspect of [
      { ...plan, approved: false },
      { ...plan, hourlyCapMinor: 999 },
      { ...plan, totalCapMinor: 999 },
      { ...plan, durationMinutes: 61 },
      { ...plan, billingCatalog: { ...plan.billingCatalog, committed: true } },
      { ...plan, billingCatalog: { ...plan.billingCatalog, billing_interval: 'MONTHLY' } }
    ]) await assert.rejects(client.createPilotVm(suspect, sessionKey));
    assert.equal(calls, 0);
  });

  it('checks ownership, polls deletion and verifies resource removal', async () => {
    let calls = 0;
    const client = new IbeeClient(config, async (url, init) => {
      calls++;
      if (calls === 1) return json(authedVm);
      if (calls === 2) {
        assert.equal(init?.method, 'DELETE');
        assert.equal(new Headers(init.headers).get('x-idempotency-key'), 'reanderly-delete-' + sessionKey);
        return json(acceptance, 202);
      }
      if (calls === 3) {
        assert.ok(String(url).endsWith('/compute/operations/op_1?workspace_id=42'));
        return json({ ...acceptance, status: 'succeeded' });
      }
      return json({}, 404);
    });
    await client.deletePilotVm('vm_1', sessionKey);
    assert.equal(calls, 4);
  });

  it('rejects an unrelated VM and does not resubmit a timed-out delete', async () => {
    let calls = 0;
    const notOurs = new IbeeClient(config, async () => { calls++; return json({ ...authedVm, tags: ['another-session'] }); });
    await assert.rejects(notOurs.deletePilotVm('vm_1', sessionKey), /ownership/);
    assert.equal(calls, 1);
    calls = 0;
    const timeout = new IbeeClient(config, async () => {
      calls++;
      if (calls === 1) return json(authedVm);
      throw new Error('lost reply');
    });
    await assert.rejects(timeout.deletePilotVm('vm_1', sessionKey), IbeeOutcomeUnknown);
    assert.equal(calls, 2);
  });

  it('does not provision or simulate a render when selecting the real provider', async () => {
    let calls = 0;
    const provider = new IbeeGpuProvider(new IbeeClient(config, async () => { calls++; return json({}); }));
    const store = new Store(null);
    store.db.wallets.u = 100000;
    await assert.rejects(new Engine(store, provider).launch('u','blender',null), (e: unknown) => e instanceof LaunchError && e.code === 'provider_not_ready');
    assert.equal((await provider.renderFrame()).ok, false);
    assert.equal(calls, 0);
    assert.equal(store.db.sessions.length, 0);
    assert.equal(store.db.wallets.u, 100000);
  });
});

describe('session lifecycle', () => {
  const setup = (gpu: MockGpuProvider) => {
    const store = new Store(null);
    store.db.wallets.u = 100000;
    return { store, engine: new Engine(store, gpu) };
  };

  it('reports failed launch and releases a partially allocated machine', async () => {
    class Failing extends MockGpuProvider {
      async start(o: GpuStartOptions): Promise<never> { await super.start(o); throw new Error('boot failed'); }
    }
    const gpu = new Failing();
    const { store, engine } = setup(gpu);
    await assert.rejects(engine.launch('u','blender',null), (e: unknown) => e instanceof LaunchError && e.code === 'launch_failed');
    assert.equal(store.db.sessions[0].state, 'stopped');
    assert.equal(gpu.machines.size, 0);
    assert.equal(store.db.wallets.u, 100000);
  });

  it('blocks duplicate runs, records cancellation during start and cleans up once', async () => {
    const gpu = new MockGpuProvider({ startDelayMs: 20 });
    const { store, engine } = setup(gpu);
    const boot = engine.launch('u','blender',null);
    const s = store.db.sessions[0];
    await assert.rejects(engine.launch('u','blender',null), /already running/);
    await assert.rejects(engine.stop(s), (e: unknown) => e instanceof LaunchError && e.code === 'cleanup_pending');
    assert.equal(s.state, 'cleanup_pending');
    await boot;
    assert.equal(s.state, 'stopped');
    assert.equal(gpu.machines.size, 0);
    assert.equal(store.db.txns.length, 1);
    assert.equal(store.db.txns[0].simulated, true);
  });

  it('keeps failed cleanup visible and blocks new runs until release succeeds', async () => {
    class Flaky extends MockGpuProvider {
      fail = true;
      async stop(machineId: string) { if (this.fail) throw new Error('stop failed'); await super.stop(machineId); }
    }
    const gpu = new Flaky();
    const { store, engine } = setup(gpu);
    const s = await engine.launch('u','blender',null);
    await assert.rejects(engine.stop(s), /not confirmed/);
    assert.equal(s.state, 'cleanup_pending');
    assert.equal(store.db.txns.length, 0);
    await assert.rejects(engine.launch('u','blender',null), /already running/);
    gpu.fail = false;
    await Promise.all([engine.stop(s), engine.stop(s)]);
    assert.equal(s.state, 'stopped');
    assert.equal(store.db.txns.length, 1);
  });
});
