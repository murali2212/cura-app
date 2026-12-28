import type { GpuProvider } from './providers/gpu.ts';
import { APPS, Store, id, now } from './store.ts';
import type { Paise, Render, Session } from './types.ts';

export const MIN_LAUNCH_MINUTES = 15;
export const RENDER_FRAME_COST: Paise = 120; // ₹1.20 per frame (placeholder price)
export const FRAMES_PER_MINUTE = 2;
export const IDLE_STOP_MINUTES = 20;
export const OFFLINE_STOP_MINUTES = 5;
export const INACTIVE_DAYS = 3 * 365;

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
  private starting = new Set<string>();
  private stopping = new Map<string, Promise<void>>();
  private tick?: Promise<void>;

  private isSimulated(s?: Session) {
    return s?.simulated ?? (s?.provider ? s.provider === 'mock' : this.gpu.simulated ?? this.gpu.name === 'mock');
  }


  notify(userId: string, kind: import('./types.ts').Notice['kind'], title: string, body: string) {
    this.db.notices.unshift({ id: id(), userId, kind, title, body, at: now(), read: false });
    if (this.db.notices.length > 2000) this.db.notices.length = 2000;
  }

  /** Cura on the PC checks in every few seconds with how long the user has been idle. */
  heartbeat(s: Session, idleSeconds: number) {
    s.minutesSinceHeartbeat = 0;
    s.idleMinutes = Math.max(0, Math.floor((Number(idleSeconds) || 0) / 60));
  }

  balance(userId: string): Paise { return this.db.wallets[userId] ?? 0; }

  addTxn(userId: string, what: string, amount: Paise, simulated = false) {
    this.db.wallets[userId] = this.balance(userId) + amount;
    this.db.txns.unshift({ id: id(), userId, at: now(), what, amount, balanceAfter: this.db.wallets[userId], simulated });
  }

  running(userId: string): Session | undefined {
    return this.db.sessions.find((s) => s.userId === userId && s.state !== 'stopped');
  }

  async launch(userId: string, appId: string, projectId: string | null, requestId?: string): Promise<Session> {
    if (this.gpu.launchBlockReason) throw new LaunchError('provider_not_ready', this.gpu.launchBlockReason);
    // Customer billing/run is not connected for a non-simulated provider. Never
    // spend using placeholder catalog rates or a simulated wallet.
    if (!this.isSimulated()) throw new LaunchError('provider_not_ready', 'Real GPU billing and guest orchestration are not verified.');
    const app = APPS.find((a) => a.id === appId);
    if (!app || app.status !== 'available' || !app.ratePerHour) throw new LaunchError('not_available', `${app?.name ?? 'This app'} is not available yet.`);
    const replay = requestId && this.db.sessions.find(s => s.userId === userId && s.requestId === requestId);
    if (replay) {
      if (replay.appId !== appId || replay.projectId !== projectId) throw new LaunchError('request_conflict', 'This run request already belongs to another project or application.');
      return replay;
    }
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
    const s: Session = { id: id(), userId, appId, projectId, requestId, machineId: '', ratePerHour: app.ratePerHour, startedAt: now(), billedMinutes: 0, cost: 0, state: 'starting', idleMinutes: 0, minutesSinceHeartbeat: 0, provider: this.gpu.name, simulated: this.isSimulated() };
    this.db.sessions.unshift(s);
    this.store.save();
    this.starting.add(s.id);
    let launched = false;
    try {
      const m = await this.gpu.start({
        appId, region: 'Mumbai', sessionId: s.id,
        onMachineAllocated: (machineId) => { s.machineId = machineId; this.store.save(); }
      });
      s.machineId = m.machineId;
      launched = true;
    } catch {
      s.stopReason ||= 'Launch failed';
      s.state = 'cleanup_pending';
      this.store.save();
    } finally { this.starting.delete(s.id); }

    if (launched && s.state === 'starting') {
      s.state = 'running';
      this.store.save();
      return s;
    }
    // A cancelled/failed start must be cleaned up before reporting stopped.
    await this.stop(s, s.stopReason || 'Launch cancelled');
    if (!launched) throw new LaunchError('launch_failed', 'The application did not start. Any allocated simulated machine was released.');
    return s;
  }

  async stop(s: Session, reason = 'Stopped by you'): Promise<void> {
    if (s.state === 'stopped') return;
    if (this.starting.has(s.id)) {
      s.state = 'cleanup_pending';
      s.stopReason ||= reason;
      this.store.save();
      throw new LaunchError('cleanup_pending', 'Launch cancellation requested. Wait for provisioning to settle and cleanup to complete.');
    }
    const already = this.stopping.get(s.id);
    if (already) return already;
    const cleanup = this.release(s, s.stopReason || reason);
    this.stopping.set(s.id, cleanup);
    try { await cleanup; } finally { this.stopping.delete(s.id); }
  }

  private async release(s: Session, reason: string) {
    const priorState = s.state;
    s.state = 'stopping';
    s.stopReason = reason;
    this.store.save();
    try {
      // All records from the original prototype were mock sessions. Never hand
      // a machine ID from one provider to another after configuration changes.
      if ((s.provider || 'mock') !== this.gpu.name) throw new Error('Provider mismatch');
      if (s.machineId) await this.gpu.stop(s.machineId, s.id);
      else if (!this.isSimulated(s)) throw new Error('Machine identity unknown');
    } catch {
      s.state = 'cleanup_pending';
      if (priorState !== 'cleanup_pending') this.notify(s.userId, 'session', 'GPU cleanup not confirmed', 'The session is no longer charging in Cura, but resource release was not confirmed. Contact support before launching again.');
      this.store.save();
      throw new LaunchError('cleanup_pending', 'GPU resource release is not confirmed. Cleanup must complete or be reconciled by an operator.');
    }
    s.state = 'stopped';
    s.endedAt = now();
    const app = APPS.find((a) => a.id === s.appId);
    const name = app?.name || s.appId;
    const proj = this.db.projects.find((p) => p.id === s.projectId);
    // Wallet was charged minute by minute; record one statement line only after release.
    this.db.txns.unshift({ id: id(), userId: s.userId, at: now(), what: `${name} session${proj ? ' · ' + proj.name : ''} · ${s.billedMinutes} min${reason !== 'Stopped by you' ? ' · ' + reason.toLowerCase() : ''}`, amount: -s.cost, balanceAfter: this.balance(s.userId), simulated: this.isSimulated(s) });
    if (reason !== 'Stopped by you') this.notify(s.userId, 'session', `${name} stopped: ${reason}`, `The session ran ${s.billedMinutes} min and cost ₹${(s.cost / 100).toFixed(2)}${this.isSimulated(s) ? ' (simulated)' : ''}.`);
    this.store.save();
  }

  /** Move the clock forward by whole minutes. Skip overlapping scheduler ticks. */
  async advance(minutes = 1): Promise<void> {
    if (this.tick) return this.tick;
    this.tick = this.advanceLoop(minutes);
    try { await this.tick; } finally { this.tick = undefined; }
  }
  private async advanceLoop(minutes: number) {
    for (let i = 0; i < minutes; i++) {
      for (const s of this.db.sessions.filter((x) => x.state === 'running')) {
        // Old persisted mock sessions or a non-simulated provider must never be
        // advanced using fake rates/clock ticks.
        if ((s.provider || 'mock') !== this.gpu.name || !this.isSimulated(s)) {
          await this.stop(s, 'Provider changed or live metering unavailable').catch(() => {});
          continue;
        }
        await this.chargeMinute(s).catch(() => {});
      }
      // Recover simulated pending cleanup, including mock starts interrupted by a restart.
      // An uncertain real deletion is deliberately not retried automatically.
      for (const s of this.db.sessions.filter((x) => x.state !== 'running' && x.state !== 'stopped' && !this.starting.has(x.id) && !this.stopping.has(x.id))) {
        if ((s.provider || 'mock') === this.gpu.name && this.isSimulated(s)) await this.stop(s, s.stopReason || 'Interrupted session').catch(() => {});
      }
      for (const userId of new Set(this.db.renders.filter((r) => r.state === 'queued' || r.state === 'rendering').map((r) => r.userId))) await this.renderMinute(userId);
    }
    this.store.save();
  }

  private async chargeMinute(s: Session) {
    if (s.state !== 'running') return;
    const perMin = Math.round(s.ratePerHour / 60);
    s.minutesSinceHeartbeat += 1;
    if (s.minutesSinceHeartbeat >= OFFLINE_STOP_MINUTES) { await this.stop(s, 'Offline for 5 minutes'); return; }
    const idleOn = this.db.settings[s.userId]?.idleStop !== false;
    if (idleOn && s.idleMinutes >= IDLE_STOP_MINUTES) { await this.stop(s, 'Idle for 20 minutes'); return; }
    const bal = this.balance(s.userId);
    if (bal < perMin) { await this.stop(s, 'Credits reached ₹0'); return; }
    const project = this.db.projects.find((p) => p.id === s.projectId && p.userId === s.userId);
    if (project && project.monthlyLimit > 0 && project.spent + perMin > project.monthlyLimit) {
      await this.stop(s, 'Project spending limit reached');
      return;
    }
    this.db.wallets[s.userId] = bal - perMin;
    s.billedMinutes += 1;
    s.cost += perMin;
    if (project) {
      project.spent += perMin;
      project.minutesUsed += 1;
      if (project.monthlyLimit > 0 && project.spent >= project.monthlyLimit) { await this.stop(s, 'Project spending limit reached'); return; }
    }
    if (this.balance(s.userId) < perMin) { await this.stop(s, 'Credits reached ₹0'); return; }
    const left = Math.floor(this.balance(s.userId) / perMin);
    if (left === MIN_LAUNCH_MINUTES && this.db.settings[s.userId]?.warnLowCredit !== false) this.notify(s.userId, 'credit', '15 minutes of credit left', 'Add credits to keep working. The session stops at ₹0.');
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
    if (this.gpu.supportsRender === false || !this.isSimulated()) {
      r.state = 'failed';
      r.error = 'Live GPU rendering is not configured. No new charge was applied.';
      this.notify(userId, 'render', 'Render unavailable', r.error);
      return;
    }
    for (let f = 0; f < FRAMES_PER_MINUTE && r.done < r.frames; f++) {
      if (this.balance(userId) < RENDER_FRAME_COST) { r.state = 'failed'; r.error = 'Out of credit'; break; }
      const project = this.db.projects.find((p) => p.id === r.projectId && p.userId === userId);
      if (!project || (project.monthlyLimit > 0 && project.spent + RENDER_FRAME_COST > project.monthlyLimit)) {
        r.state = 'failed';
        r.error = project ? 'Project spending limit reached' : 'Project was deleted';
        break;
      }
      const res = await this.gpu.renderFrame(null, r.done + 1);
      if (r.state !== 'rendering') break;
      if (!res.ok) { r.state = 'failed'; r.error = res.error; break; }
      if (!this.db.projects.includes(project) || (project.monthlyLimit > 0 && project.spent + RENDER_FRAME_COST > project.monthlyLimit)) {
        r.state = 'failed';
        r.error = 'Project was deleted or spending limit changed';
        break;
      }
      r.done += 1;
      r.cost += RENDER_FRAME_COST;
      this.db.wallets[userId] = this.balance(userId) - RENDER_FRAME_COST;
      project.spent += RENDER_FRAME_COST;
    }
    if (r.state === 'rendering' && r.done >= r.frames) r.state = 'done';
    if (r.state === 'done') this.notify(userId, 'render', `Render finished · ${r.name}`, `${r.frames} frames, ₹${(r.cost / 100).toFixed(2)}.`);
    if (r.state === 'failed') this.notify(userId, 'render', `Render failed · ${r.name}`, `${r.error ?? 'Unknown error'}. Stopped at frame ${r.done} of ${r.frames}. You can re-run it.`);
    if (r.state !== 'rendering' && r.cost > 0) {
      const p = this.db.projects.find((x) => x.id === r!.projectId);
      this.db.txns.unshift({ id: id(), userId, at: now(), what: `Render · ${p?.name ?? 'project'} · ${r.name}, ${r.done} frames${r.state === 'failed' ? ' (failed)' : ''}`, amount: -r.cost, balanceAfter: this.balance(userId), simulated: this.isSimulated() });
    }
  }
}
