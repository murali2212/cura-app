import { randomUUID } from 'node:crypto';
import { IbeeClient, IbeeGpuProvider, readIbeeConfig } from './ibee.ts';

export interface GpuStartOptions {
  appId: string;
  region: string;
  sessionId: string;
  /** Record provider resource identifiers immediately, before awaiting readiness. */
  onMachineAllocated: (machineId: string) => void;
}

export interface GpuProvider {
  readonly name: string;
  readonly simulated?: boolean;
  readonly launchBlockReason?: string;
  readonly supportsRender?: boolean;
  preflight?(): Promise<{ reachable: true }>;
  /** Return only after application readiness, not just VM power-on. */
  start(opts: GpuStartOptions): Promise<{ machineId: string; gpu: string; region: string }>;
  stop(machineId: string, sessionId?: string): Promise<void>;
  renderFrame(machineId: string | null, frame: number): Promise<{ ok: boolean; error?: string }>;
}

export class MockGpuProvider implements GpuProvider {
  readonly name = 'mock';
  readonly simulated = true;
  readonly supportsRender = true;
  machines = new Set<string>();
  constructor(private opts: { startDelayMs?: number; failEveryNthFrame?: number } = {}) {}

  async start(o: GpuStartOptions) {
    await new Promise((r) => setTimeout(r, this.opts.startDelayMs ?? 0));
    const machineId = 'mock-' + randomUUID().slice(0, 8);
    this.machines.add(machineId);
    o.onMachineAllocated(machineId);
    return { machineId, gpu: 'NVIDIA L4 · 24 GB (simulated)', region: o.region };
  }
  async stop(machineId: string) { this.machines.delete(machineId); }
  async renderFrame(_m: string | null, frame: number) {
    const n = this.opts.failEveryNthFrame;
    if (n && frame > 0 && frame % n === 0) return { ok: false, error: 'GPU lost (simulated)' };
    return { ok: true };
  }
}

export function makeGpuProvider(kind = process.env.GPU_PROVIDER || 'mock'): GpuProvider {
  if (kind === 'mock') return new MockGpuProvider({ startDelayMs: 1500 });
  if (kind === 'ibee') return new IbeeGpuProvider(new IbeeClient(readIbeeConfig(process.env)));
  throw new Error('Unknown GPU_PROVIDER. Choose mock (simulation) or ibee (restricted preflight).');
}
