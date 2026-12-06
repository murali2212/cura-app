import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { ageOn } from '../src/privacy.ts';
import { MockGpuProvider } from '../src/providers/gpu.ts';
import { LocalDiskStorage, cleanPath } from '../src/providers/storage.ts';
import { Store } from '../src/store.ts';

const store = new Store(null);
const gpu = new MockGpuProvider({ failEveryNthFrame: 0 });
const storage = new LocalDiskStorage(join(mkdtempSync(join(tmpdir(), 'cura-')), 'drive'));
const { app, engine } = createApp({ store, gpu, storage, simulatedPayments: true });
let base = '';
let server: ReturnType<typeof app.listen>;

before(() => new Promise<void>((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; r(); }); }));
after(() => new Promise<void>((r) => server.close(() => r())));

async function call(method: string, path: string, body?: unknown, tok?: string) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const adultDob = '1995-04-12';
async function signup(email: string, extra: Record<string, unknown> = {}) {
  const r = await call('POST', '/auth/signup', { name: 'Test', email, dob: adultDob, consents: { service: true }, ...extra });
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
  it('exports and then erases a user', async () => {
    const t = await signup('gone@x.in');
    await call('POST', '/wallet/topup', { amount: 20000 }, t);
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
    await call('POST', '/wallet/topup', { amount: 20000 }, t); // ₹200 = 200 min of Blender at ₹60/h
    const s = await call('POST', '/sessions', { appId: 'blender', projectId: p.id }, t);
    assert.equal(s.status, 201);
    assert.equal((await call('POST', '/sessions', { appId: 'resolve' }, t)).body.code, 'already_running');
    await engine.advance(10);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.balance, 20000 - 1000);
    assert.equal(st.session.billedMinutes, 10);
    await engine.advance(500);
    const st2 = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st2.session, null);
    assert.equal(st2.lastStopped.stopReason, 'Credits reached ₹0');
    assert.ok(st2.balance >= 0);
  });
  it('stops at the project spending limit', async () => {
    const t = await signup('limit@x.in');
    const p = (await call('POST', '/projects', { name: 'L', appId: 'resolve' }, t)).body;
    await call('PATCH', '/projects/' + p.id, { monthlyLimit: 500 }, t); // ₹5
    await call('POST', '/wallet/topup', { amount: 20000 }, t);
    await call('POST', '/sessions', { appId: 'resolve', projectId: p.id }, t);
    await engine.advance(10);
    const st = (await call('GET', '/status', undefined, t)).body;
    assert.equal(st.lastStopped.stopReason, 'Project spending limit reached');
  });
  it('rejects apps that are not available', async () => {
    const t = await signup('na@x.in');
    await call('POST', '/wallet/topup', { amount: 200000 }, t);
    assert.equal((await call('POST', '/sessions', { appId: 'unreal' }, t)).body.code, 'not_available');
  });
});

describe('renders', () => {
  it('runs queued renders on the mock GPU and bills per frame', async () => {
    const t = await signup('render@x.in');
    await call('POST', '/wallet/topup', { amount: 50000 }, t);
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
    const ls = await call('GET', '/drive?path=Projects', undefined, t);
    assert.equal(ls.body.entries[0].name, 'a.txt');
    assert.throws(() => cleanPath('../other-user/x'));
    const bad = await call('GET', '/drive?path=' + encodeURIComponent('../../etc'), undefined, t);
    assert.equal(bad.status, 400);
  });
});
