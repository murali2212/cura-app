import type { GpuProvider } from './providers/gpu.ts';
import { APPS, Store, id, now } from './store.ts';
import type { Paise, Render, Session } from './types.ts';

export const MIN_LAUNCH_MINUTES = 15;
export const RENDER_FRAME_COST: Paise = 120; // ₹1.20 per frame (placeholder price)
export const FRAMES_PER_MINUTE = 2;

export class LaunchError extends Error {
  constructor(public code: string, msg: string) { super(msg); }
}

/**
 * Sessions, billing and renders. Time moves only through advance(minutes),
 * so tests can drive it exactly; the server calls it on a timer.
 */
export class Engine {
  constructor(private store: Store, private gpu: GpuProvider) {}
  get db() { return this.store.db; }

  balance(userId: string): Paise { return this.db.wallets[userId] ?? 0; }

  addTxn(userId: string, what: string, amount: Paise, simulated = false) {
    this.db.wallets[userId] = this.balance(userId) + amount;
    this.db.txns.unshift({ id: id(), userId, at: now(), what, amount, balanceAfter: this.db.wallets[userId], simulated });
  }

  running(userId: string): Session | undefined {
    return this.db.sessions.find((s) => s.userId === userId && s.state !== 'stopped');
  }

  async launch(userId: string, appId: string, projectId: string | null): Promise<Session> {
    const app = APPS.find((a) => a.id === appId);
    if (!app || app.status !== 'available' || !app.ratePerHour) throw new LaunchError('not_available', `${app?.name ?? 'This app'} is not available yet.`);
    const cur = this.running(userId);
    if (cur) throw new LaunchError('already_running', `${APPS.find((a) => a.id === cur.appId)?.name} is already running. Stop it first.`);
    const need = Math.ceil((app.ratePerHour * MIN_LAUNCH_MINUTES) / 60);
    if (this.balance(userId) < need) throw new LaunchError('low_credit', `You need at least ₹${(need / 100).toFixed(0)} (15 minutes) of credit to open ${app.name}.`);
    if (projectId) {
      const p = this.db.projects.find((x) => x.id === projectId && x.userId === userId);
      if (!p) throw new LaunchError('no_project', 'Project not found.');
      if (p.monthlyLimit > 0 && p.spent >= p.monthlyLimit) throw new LaunchError('limit', 'This project has reached its monthly spending limit.');
      p.openedAt = now();
    }
    const s: Session = { id: id(), userId, appId, projectId, machineId: '', ratePerHour: app.ratePerHour, startedAt: now(), billedMinutes: 0, cost: 0, state: 'starting' };
    this.db.sessions.unshift(s);
    this.store.save();
    const m = await this.gpu.start({ appId, region: 'Mumbai' });
    if (s.state === 'starting') { s.machineId = m.machineId; s.state = 'running'; }
    else await this.gpu.stop(m.machineId); // stopped while starting
    this.store.save();
    return s;
  }

  async stop(s: Session, reason = 'Stopped by you') {
    if (s.state === 'stopped') return;
    s.state = 'stopped';
    s.stopReason = reason;
    s.endedAt = now();
    if (s.machineId) await this.gpu.stop(s.machineId);
    const app = APPS.find((a) => a.id === s.appId)!;
    const proj = this.db.projects.find((p) => p.id === s.projectId);
    // Wallet was charged minute by minute; record one statement line now.
    this.db.txns.unshift({ id: id(), userId: s.userId, at: now(), what: `${app.name} session${proj ? ' · ' + proj.name : ''} · ${s.billedMinutes} min${reason !== 'Stopped by you' ? ' · ' + reason.toLowerCase() : ''}`, amount: -s.cost, balanceAfter: this.balance(s.userId) });
    this.store.save();
  }

  /** Move the clock forward by whole minutes. */
  async advance(minutes = 1) {
    for (let i = 0; i < minutes; i++) {
      for (const s of this.db.sessions.filter((x) => x.state === 'running')) await this.chargeMinute(s);
      for (const userId of new Set(this.db.renders.filter((r) => r.state === 'queued' || r.state === 'rendering').map((r) => r.userId))) await this.renderMinute(userId);
    }
    this.store.save();
  }

  private async chargeMinute(s: Session) {
    const perMin = Math.round(s.ratePerHour / 60);
    const bal = this.balance(s.userId);
    if (bal < perMin) { await this.stop(s, 'Credits reached ₹0'); return; }
    this.db.wallets[s.userId] = bal - perMin;
    s.billedMinutes += 1;
    s.cost += perMin;
    const p = this.db.projects.find((x) => x.id === s.projectId);
    if (p) {
      p.spent += perMin;
      p.minutesUsed += 1;
      if (p.monthlyLimit > 0 && p.spent >= p.monthlyLimit) { await this.stop(s, 'Project spending limit reached'); return; }
    }
    if (this.balance(s.userId) < perMin) await this.stop(s, 'Credits reached ₹0');
  }

  private async renderMinute(userId: string) {
    // One render runs at a time per user; the rest wait in the queue.
    let r: Render | undefined = this.db.renders.find((x) => x.userId === userId && x.state === 'rendering');
    if (!r) {
      const q = this.db.renders.filter((x) => x.userId === userId && x.state === 'queued');
      r = q[q.length - 1];
      if (!r) return;
      r.state = 'rendering';
    }
    for (let f = 0; f < FRAMES_PER_MINUTE && r.done < r.frames; f++) {
      if (this.balance(userId) < RENDER_FRAME_COST) { r.state = 'failed'; r.error = 'Out of credit'; break; }
      const res = await this.gpu.renderFrame(null, r.done + 1);
      if (!res.ok) { r.state = 'failed'; r.error = res.error; break; }
      r.done += 1;
      r.cost += RENDER_FRAME_COST;
      this.db.wallets[userId] = this.balance(userId) - RENDER_FRAME_COST;
      const p = this.db.projects.find((x) => x.id === r!.projectId);
      if (p) p.spent += RENDER_FRAME_COST;
    }
    if (r.state === 'rendering' && r.done >= r.frames) r.state = 'done';
    if (r.state !== 'rendering' && r.cost > 0) {
      const p = this.db.projects.find((x) => x.id === r!.projectId);
      this.db.txns.unshift({ id: id(), userId, at: now(), what: `Render · ${p?.name ?? 'project'} · ${r.name}, ${r.done} frames${r.state === 'failed' ? ' (failed)' : ''}`, amount: -r.cost, balanceAfter: this.balance(userId) });
    }
  }
}
