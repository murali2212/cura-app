import { randomUUID } from 'node:crypto';

/**
 * A cloud GPU machine provider. Today only the mock exists.
 * Planned adapters: IBEE (Windows L4), AWS Mumbai g4dn as fallback.
 */
export interface GpuProvider {
  readonly name: string;
  /** Start a Windows GPU machine with the app installed. Resolves when it is ready to stream. */
  start(opts: { appId: string; region: string }): Promise<{ machineId: string; gpu: string; region: string }>;
  stop(machineId: string): Promise<void>;
  /** Render frames headlessly. Calls onFrame for every finished frame. */
  renderFrame(machineId: string | null, frame: number): Promise<{ ok: boolean; error?: string }>;
}

export class MockGpuProvider implements GpuProvider {
  readonly name = 'mock';
  machines = new Set<string>();
  constructor(private opts: { startDelayMs?: number; failEveryNthFrame?: number } = {}) {}

  async start(o: { appId: string; region: string }) {
    await new Promise((r) => setTimeout(r, this.opts.startDelayMs ?? 0));
    const machineId = 'mock-' + randomUUID().slice(0, 8);
    this.machines.add(machineId);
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
  if (kind !== 'mock') console.warn(`[cura] GPU provider "${kind}" is not built yet, using mock.`);
  return new MockGpuProvider({ startDelayMs: 1500 });
}
