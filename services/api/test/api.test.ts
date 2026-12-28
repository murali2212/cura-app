import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { sweepInactive } from '../src/erase.ts';
import { ageOn } from '../src/privacy.ts';
import { OutboxEmail } from '../src/providers/email.ts';
import { MockGpuProvider } from '../src/providers/gpu.ts';
import { MockPayments, signBody } from '../src/providers/payments.ts';
import { LocalDiskStorage, cleanPath } from '../src/providers/storage.ts';
import { Store } from '../src/store.ts';

const store = new Store(null);
const gpu = new MockGpuProvider({ failEveryNthFrame: 0 });
const testDir = mkdtempSync(join(tmpdir(), 'cura-'));
const storage = new LocalDiskStorage(join(testDir, 'drive'));
const email = new OutboxEmail(null);
const payments = new MockPayments('test-secret');
const { app, engine } = createApp({ store, gpu, storage, email, payments, devCodes: true });
let base = '';
let server: ReturnType<typeof app.listen>;

before(() => new Promise<void>((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; r(); }); }));
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(testDir, { recursive: true, force: true });
});

async function call(method: string, path: string, body?: unknown, tok?: string) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const adultDob = '1995-04-12';
/** Add credits through the same signed payment path the app uses. */
async function topup(tok: string, amount: number) {
  const o = await call('POST', '/payments/orders', { amount, method: 'UPI' }, tok);
  assert.equal(o.status, 201, JSON.stringify(o.body));
  return call('POST', `/payments/orders/${o.body.id}/simulate`, {}, tok);
}
/** Advance the clock while the desktop app keeps sending heartbeats. */
async function runFor(minutes: number, idleSeconds = 0) {
  for (let i = 0; i < minutes; i++) {
    for (const s of store.db.sessions.filter((x) => x.state === 'running')) engine.heartbeat(s, idleSeconds);
    await engine.advance(1);
  }
}
async function signup(email: string, extra: Record<string, unknown> = {}) {
  const r = await call('POST', '/auth/signup', { name: 'Test', email, dob: adultDob, consents: { service: true }, sample: false, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.token as string;
}

describe('age and consent (DPDP)', () => {
  it('computes age correctly around birthdays', () => {
    const d = new Date(Date.UTC(2026, 11, 6));
    assert.equal(ageOn('2008-12-06', d), 18);
    assert.equal(ageOn('2008-12-07', d), 17);
    assert.equal(ageOn('2030-01-01', d), null);
    assert.equal(ageOn('nonsense', d), null);
  });
  it('blocks under-18 sign-ups and stores no date of birth', async () => {
    const teen = new Date(); teen.setUTCFullYear(teen.getUTCFullYear() - 16);
    const r = await call('POST', '/auth/signup', { name: 'Kid', email: 'kid@x.in', dob: teen.toISOString().slice(0, 10), consents: { service: true } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'underage');
    assert.ok(!store.db.users.some((u) => u.email === 'kid@x.in'));
    await signup('adult@x.in');
    assert.ok(!JSON.stringify(store.db.users).includes(adultDob));
  });
  it('requires the service consent and records each purpose', async () => {
    const r = await call('POST', '/auth/signup', { name: 'A', email: 'noconsent@x.in', dob: adultDob, consents: {} });
    assert.equal(r.body.code, 'consent_required');
    const t = await signup('c@x.in', { consents: { service: true, product_emails: true } });
    const c = await call('GET', '/privacy/consents', undefined, t);
    const byId = Object.fromEntries(c.body.current.map((x: { id: string; granted: boolean }) => [x.id, x.granted]));
    assert.deepEqual(byId, { service: true, product_emails: true, usage_analytics: false });
    await call('POST', '/privacy/consents', { purpose: 'product_emails', granted: false }, t);
    const c2 = await call('GET', '/privacy/consents', undefined, t);
    assert.equal(c2.body.current.find((x: { id: string }) => x.id === 'product_emails').granted, false);
    assert.equal(c2.body.history.length, 4);
  });
  it('does not return a partial export if storage is unavailable', async (test) => {
    const t = await signup('export-storage@x.in');
    const request = () => fetch(base + '/privacy/export', { headers: { authorization: 'Bearer ' + t } });
    const empty = await request();
    assert.equal(empty.status, 200);
    assert.deepEqual((await empty.json()).cloudDriveFiles, []);
    test.mock.method(storage, 'walk', async () => { throw new Error('storage unavailable'); });
    const failed = await request();
    assert.equal(failed.status, 503);
    assert.equal(failed.headers.get('cache-control'), 'no-store');
    assert.equal(failed.headers.get('content-disposition'), null);
    assert.equal((await failed.json()).code, 'storage_unavailable');
  });
  it('drains an upload before erasure and rejects new writes during deletion', async (test) => {
    const t = await signup('erase-on-upload@x.in');
    const user = store.db.users.find(entry => entry.email === 'erase-on-upload@x.in')!;
    const put = storage.put.bind(storage);
    let entered!: () => void;
    let resume!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { resume = resolve; });
    test.mock.method(storage, 'put', async (...args: Parameters<typeof storage.put>) => {
      entered();
      await blocked;
      await put(...args);
    });
    const upload = fetch(base + '/drive/file?path=fixture.bin', {
      method: 'PUT', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/octet-stream' }, body: 'synthetic'
    });
    await started;
    const deletion = call('DELETE', '/me', { confirm: user.email }, t);
    try {
      for (let i = 0; i < 100 && !user.erasureRequestedAt; i++) await new Promise(resolve => setTimeout(resolve, 10));
      assert.ok(user.erasureRequestedAt);
      const denied = await call('POST', '/drive/folder', { path: 'new-folder' }, t);
      assert.equal(denied.status, 409);
      assert.equal(denied.body.code, 'erasure_pending');
    } finally {
      resume();
      assert.equal((await upload).status, 201);
      assert.equal((await deletion).status, 200);
    }
    await assert.rejects(storage.get(user.id, 'fixture.bin'), { code: 'ENOENT' });
    assert.equal((await call('GET', '/me', undefined, t)).status, 401);
  });
  it('exports and then erases a user', async () => {
    const t = await signup('gone@x.in');
    await topup(t, 20000);
    await call('POST', '/projects', { name: 'Doomed', appId: 'blender' }, t);
    const ex = await call('GET', '/privacy/export', undefined, t);
    assert.equal(ex.body.user.email, 'gone@x.in');
    assert.equal(ex.body.projects.length, 1);
    assert.equal((await call('DELETE', '/me', { confirm: 'wrong' }, t)).status, 400);
    assert.equal((await call('DELETE', '/me', { confirm: 'gone@x.in' }, t)).status, 200);
    assert.equal((await call('GET', '/me', undefined, t)).status, 401);
    const dump = JSON.stringify(store.db);
    assert.ok(!dump.includes('gone@x.in'));
    assert.ok(store.db.txns.some((x) => x.userId.startsWith('erased-')), 'tax record kept, pseudonymised');
  });
});

describe('sessions and billing', () => {
  it('needs 15 minutes of credit, charges per minute and stops at ₹0', async () => {
    const t = await signup('bill@x.in');
    const p = (await call('POST', '/projects', { name: 'Ravel', appId: 'blender' }, t)).body;
    const low = await call('POST', '/sessions', { appId: 'blender', projectId: p.id }, t);
    assert.equal(low.body.code, 'low_credit');
    await topup(t, 20000); // ₹200 = 200 min of Blender at ₹60/h
    const s = await call('POST', '/sessions', { appId: 'blender', projectId: p.id }, t);
    assert.equal(s.status, 201);
    assert.equal((await call('POST', '/sessions', { appId: 'resolve' }, t)).body.code, 'already_running');
    await runFor(10);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.balance, 20000 - 1000);
    assert.equal(st.session.billedMinutes, 10);
    await runFor(500);
    const st2 = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st2.session, null);
    assert.equal(st2.lastStopped.stopReason, 'Credits reached ₹0');
    assert.ok(st2.balance >= 0);
  });
  it('stops at the project spending limit', async () => {
    const t = await signup('limit@x.in');
    const p = (await call('POST', '/projects', { name: 'L', appId: 'resolve' }, t)).body;
    await call('PATCH', '/projects/' + p.id, { monthlyLimit: 500 }, t); // ₹5
    await topup(t, 20000);
    await call('POST', '/sessions', { appId: 'resolve', projectId: p.id }, t);
    await runFor(10);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.lastStopped.stopReason, 'Project spending limit reached');
  });
  it('stops before the next simulated minute would exceed the cap', async () => {
    const t = await signup('limit-remainder@x.in');
    await topup(t, 20000);
    const p = (await call('POST', '/projects', { name: 'Cap', appId: 'blender' }, t)).body;
    await call('PATCH', '/projects/' + p.id, { monthlyLimit: 150 }, t);
    assert.equal((await call('POST', '/sessions', { appId: 'blender', projectId: p.id }, t)).status, 201);
    await runFor(2);
    const status = (await call('GET', '/status', undefined, t)).body;
    assert.equal(status.lastStopped.cost, 100);
    assert.equal(status.lastStopped.stopReason, 'Project spending limit reached');
    assert.equal(status.balance, 19900);
  });
  it('replays a run by account and request ID without allocating again', async () => {
    const first = await signup('run-replay-a@x.in');
    const second = await signup('run-replay-b@x.in');
    await topup(first, 20000);
    await topup(second, 20000);
    const request = { appId: 'blender', requestId: randomUUID() };
    const [a, b] = await Promise.all([call('POST', '/sessions', request, first), call('POST', '/sessions', request, first)]);
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.equal(a.body.id, b.body.id);
    assert.equal((await call('POST', '/sessions', { ...request, appId: 'resolve' }, first)).body.code, 'request_conflict');
    const separate = await call('POST', '/sessions', request, second);
    assert.equal(separate.status, 201);
    assert.notEqual(separate.body.id, a.body.id);
    assert.equal((await call('POST', '/sessions/' + a.body.id + '/stop', undefined, second)).status, 404);
    await call('POST', '/sessions/' + a.body.id + '/stop', undefined, first);
    const replay = await call('POST', '/sessions', request, first);
    assert.equal(replay.body.id, a.body.id);
    assert.equal(replay.body.state, 'stopped');
  });
  it('rejects apps that are not available', async () => {
    const t = await signup('na@x.in');
    await topup(t, 200000);
    assert.equal((await call('POST', '/sessions', { appId: 'unreal' }, t)).body.code, 'not_available');
  });
});

describe('renders', () => {
  it('fails before a simulated frame would exceed the cap', async () => {
    const t = await signup('render-cap@x.in');
    await topup(t, 20000);
    const p = (await call('POST', '/projects', { name: 'Frame cap', appId: 'blender' }, t)).body;
    await call('PATCH', '/projects/' + p.id, { monthlyLimit: 100 }, t);
    const r = (await call('POST', '/renders', { projectId: p.id, frames: 2 }, t)).body;
    await engine.advance(1);
    const renders = (await call('GET', '/renders', undefined, t)).body;
    const result = renders.find((item: { id: string }) => item.id === r.id);
    assert.equal(result.state, 'failed');
    assert.equal(result.done, 0);
    assert.equal(result.cost, 0);
    assert.equal(result.error, 'Project spending limit reached');
    assert.equal((await call('GET', '/wallet', undefined, t)).body.balance, 20000);
  });
  it('runs queued renders on the mock GPU and bills per frame', async () => {
    const t = await signup('render@x.in');
    await topup(t, 50000);
    const p = (await call('POST', '/projects', { name: 'R', appId: 'blender' }, t)).body;
    const r = (await call('POST', '/renders', { projectId: p.id, name: 'Stills', frames: 5 }, t)).body;
    await engine.advance(3);
    const list = (await call('GET', '/renders', undefined, t)).body;
    const done = list.find((x: { id: string }) => x.id === r.id);
    assert.equal(done.state, 'done');
    assert.equal(done.done, 5);
    assert.equal(done.cost, 600);
  });
});

describe('cloud drive', () => {
  it('stores files per user and refuses path escapes', async () => {
    const t = await signup('drive@x.in');
    const put = await fetch(base + '/drive/file?path=' + encodeURIComponent('Projects/a.txt'), { method: 'PUT', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/octet-stream' }, body: 'hello' });
    assert.equal(put.status, 201);
    assert.equal((await call('PUT', '/drive/file?path=Projects/a.txt', { wrong: 'type' }, t)).status, 415);
    const file = await fetch(base + '/drive/file?path=Projects/a.txt', { headers: { authorization: 'Bearer ' + t } });
    assert.equal(await file.text(), 'hello');
    const ls = await call('GET', '/drive?path=Projects', undefined, t);
    assert.equal(ls.body.entries[0].name, 'a.txt');
    assert.throws(() => cleanPath('../other-user/x'));
    const bad = await call('GET', '/drive?path=' + encodeURIComponent('../../etc'), undefined, t);
    assert.equal(bad.status, 400);
  });
});

describe('auto-stops', () => {
  it('stops after 20 minutes idle', async () => {
    const t = await signup('idle@x.in');
    await topup(t, 50000);
    await call('POST', '/sessions', { appId: 'blender' }, t);
    await runFor(25, 21 * 60);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.session, null);
    assert.equal(st.lastStopped.stopReason, 'Idle for 20 minutes');
    assert.ok(st.unread > 0, 'user is told why it stopped');
  });
  it('stops after 5 minutes without a heartbeat', async () => {
    const t = await signup('offline@x.in');
    await topup(t, 50000);
    await call('POST', '/sessions', { appId: 'blender' }, t);
    await engine.advance(6);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.lastStopped.stopReason, 'Offline for 5 minutes');
  });
});

describe('payments (simulated)', () => {
  it('credits only verified, exact, first-time payments', async () => {
    const t = await signup('pay@x.in');
    assert.equal((await call('POST', '/payments/orders', { amount: 12345 }, t)).status, 400);
    const o = (await call('POST', '/payments/orders', { amount: 50000 }, t)).body;
    const ev = { orderId: o.id, paymentId: 'pay_1', amount: 50000, status: 'captured' };
    const raw = JSON.stringify(ev);
    const post = (body: string, sig: string) => fetch(base + '/payments/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig }, body });
    assert.equal((await post(raw, 'forged')).status, 400);
    assert.equal((await post(raw, signBody('test-secret', raw))).status, 200);
    assert.equal((await post(raw, signBody('test-secret', raw))).status, 200); // replay
    assert.equal((await call('GET', '/wallet', undefined, t)).body.balance, 50000);
    const o2 = (await call('POST', '/payments/orders', { amount: 20000 }, t)).body;
    const wrong = JSON.stringify({ orderId: o2.id, paymentId: 'pay_2', amount: 99, status: 'captured' });
    await post(wrong, signBody('test-secret', wrong));
    assert.equal((await call('GET', '/wallet', undefined, t)).body.balance, 50000, 'wrong amount not credited');
    const failed = await call('POST', '/payments/orders/' + o2.id + '/simulate', { outcome: 'fail' }, t);
    assert.equal(failed.body.order.status, 'failed');
    assert.equal(failed.body.balance, 50000);
    assert.ok((await call('GET', '/wallet', undefined, t)).body.txns.every((x: { simulated: boolean }) => x.simulated));
  });
});

describe('sign-in and account', () => {
  it('signs in with a one-time email code', async () => {
    await signup('otp@x.in');
    const r = await call('POST', '/auth/login', { email: 'otp@x.in' });
    assert.match(r.body.devCode, /^\d{6}$/);
    assert.equal((await call('POST', '/auth/verify', { email: 'otp@x.in', code: '000000' })).status, 400);
    const ok = await call('POST', '/auth/verify', { email: 'otp@x.in', code: r.body.devCode });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.equal((await call('POST', '/auth/verify', { email: 'otp@x.in', code: r.body.devCode })).status, 400, 'code works once');
    assert.ok(!JSON.stringify(store.db.otps).includes(r.body.devCode), 'codes stored hashed');
  });
  it('changes email only after a code sent to the new address', async () => {
    const t = await signup('old@x.in');
    const r = await call('POST', '/me/email', { email: 'new@x.in' }, t);
    assert.ok(email.sent.some((m) => m.to === 'new@x.in'));
    assert.equal((await call('POST', '/me/email/verify', { email: 'new@x.in', code: '111111' }, t)).status, 400);
    const ok = await call('POST', '/me/email/verify', { email: 'new@x.in', code: r.body.devCode }, t);
    assert.equal(ok.body.user.email, 'new@x.in');
  });
  it('keeps each user\'s data separate', async () => {
    const a = await signup('a1@x.in');
    const b = await signup('b1@x.in');
    const p = (await call('POST', '/projects', { name: 'Secret', appId: 'blender' }, a)).body;
    assert.equal((await call('GET', '/projects/' + p.id, undefined, b)).status, 404);
    assert.equal((await call('GET', '/search?q=secret', undefined, b)).body.length, 0);
    assert.equal((await call('GET', '/search?q=secret', undefined, a)).body[0].kind, 'Project');
  });
});

describe('sample projects', () => {
  it('seeds the sample set on sign-up and removes it cleanly', async () => {
    const t = await signup('sample@x.in', { sample: true });
    const ps = (await call('GET', '/projects', undefined, t)).body;
    assert.equal(ps.length, 6);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.balance, 124050);
    const found = (await call('GET', '/search?q=textures', undefined, t)).body;
    assert.ok(found.some((x: { kind: string }) => x.kind === 'File'));
    await call('POST', '/sample/remove', {}, t);
    assert.equal((await call('GET', '/projects', undefined, t)).body.length, 0);
    await call('POST', '/sample/add', {}, t);
    assert.equal((await call('GET', '/status', undefined, t)).body.balance, 124050, 'adding samples back never adds credit');
  });
});

describe('privacy extras', () => {
  it('has a Hindi notice and logs complaints with a 30-day due date', async () => {
    const hi = (await call('GET', '/privacy/notice?lang=hi')).body;
    assert.equal(hi.lang, 'hi');
    const t = await signup('griev@x.in');
    const g = await call('POST', '/grievances', { email: 'griev@x.in', subject: 'Delete my data', body: 'Please' });
    assert.match(g.body.ticket, /^CUR-\d+$/);
    const days = (new Date(g.body.dueAt).getTime() - Date.now()) / 86400000;
    assert.ok(days > 29 && days <= 30);
    assert.ok(t);
  });
  it('warns inactive accounts 48 hours before erasing them', async () => {
    const t = await signup('sleepy@x.in');
    const u = store.db.users.find((x) => x.email === 'sleepy@x.in')!;
    const threeYears = 3 * 365 * 86400000;
    u.lastActiveAt = new Date(Date.now() - threeYears + 3600000).toISOString(); // 1 h short of 3 years
    const r1 = await sweepInactive(store, engine, storage, email);
    assert.equal(r1.warned, 1);
    assert.ok(email.sent.some((m) => m.to === 'sleepy@x.in' && /48 hours/.test(m.subject)));
    assert.equal((await sweepInactive(store, engine, storage, email)).erased, 0, 'not before 48 h');
    const later = new Date(Date.now() + 49 * 3600000);
    assert.equal((await sweepInactive(store, engine, storage, email, later)).erased, 1);
    assert.equal((await call('GET', '/me', undefined, t)).status, 401);
  });
});
