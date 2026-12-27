import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { createApp } from '../src/app.ts';
import { GoogleAuth, type GoogleAuthConfig } from '../src/providers/google-auth.ts';
import { MockGpuProvider } from '../src/providers/gpu.ts';
import { LocalDiskStorage } from '../src/providers/storage.ts';
import { OutboxEmail } from '../src/providers/email.ts';
import { Store } from '../src/store.ts';

const config: GoogleAuthConfig = { clientId: 'test.apps.googleusercontent.com', clientSecret: 'fixture-only', redirectUri: 'http://localhost:8787/auth/google/callback' };
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const json64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
function jwt(claims: Record<string, unknown>) {
  const payload = json64({ alg: 'RS256', kid: jwk.kid }) + '.' + json64(claims);
  return payload + '.' + sign('RSA-SHA256', Buffer.from(payload), privateKey).toString('base64url');
}
function fixture() {
  let timestamp = Date.now();
  let receivedVerifier = '';
  let issued = '';
  const request = async (input: URL | RequestInfo, init?: RequestInit) => {
    if (String(input).includes('/certs')) return Response.json({ keys: [jwk] });
    if (String(input).includes('/token')) {
      const form = init?.body as URLSearchParams;
      receivedVerifier = form.get('code_verifier') || '';
      assert.equal(form.get('client_secret'), config.clientSecret);
      return Response.json({ id_token: issued });
    }
    throw new Error('Unexpected test request');
  };
  const auth = new GoogleAuth(config, request as typeof fetch, () => timestamp);
  const claims = (url: URL, overwrite: Record<string, unknown> = {}) => {
    issued = jwt({ iss: 'https://accounts.google.com', aud: config.clientId, iat: Math.floor(timestamp / 1000), exp: Math.floor(timestamp / 1000) + 300, nonce: url.searchParams.get('nonce'), sub: 'stable-google-user', email: 'verified@example.test', email_verified: true, name: 'Verified Tester', ...overwrite });
  };
  return { auth, claims, advance: (ms: number) => { timestamp += ms; }, verifier: () => receivedVerifier };
}

it('Google PKCE flow requires independent poll secret and consumes verified result once', async () => {
  const f = fixture();
  const flow = f.auth.start({ mode: 'login' });
  const url = new URL(flow.authorizationUrl);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
  assert.equal(url.searchParams.get('redirect_uri'), config.redirectUri);
  assert.ok(!flow.authorizationUrl.includes(flow.pollToken));
  assert.notEqual(url.searchParams.get('state'), flow.pollToken);
  assert.equal(f.auth.poll(flow.pollToken).status, 'pending');
  assert.equal(await f.auth.callback('wrong-state', 'code', false), false);
  f.claims(url);
  assert.equal(await f.auth.callback(url.searchParams.get('state')!, 'test-code', false), true);
  assert.ok(f.verifier().length >= 43);
  assert.equal(f.auth.poll(url.searchParams.get('state')!).status, 'expired');
  const result = f.auth.poll(flow.pollToken);
  assert.equal(result.status, 'complete');
  if (result.status === 'complete') assert.equal(result.identity.sub, 'stable-google-user');
  assert.equal(f.auth.poll(flow.pollToken).status, 'expired');
  assert.equal(await f.auth.callback(url.searchParams.get('state')!, 'test-code', false), false);
});

it('Google rejects invalid issuer, audience, nonce, expiry and unverified email', async () => {
  for (const altered of [
    { iss: 'https://example.test' }, { aud: 'other' }, { nonce: 'wrong' }, { exp: 0 }, { email_verified: false }
  ]) {
    const f = fixture(), flow = f.auth.start({ mode: 'login' }), url = new URL(flow.authorizationUrl);
    f.claims(url, altered);
    assert.equal(await f.auth.callback(url.searchParams.get('state')!, 'test-code', false), false);
    assert.equal(f.auth.poll(flow.pollToken).status, 'failed');
  }
});

it('Google callback failure, cancellation and flow expiry cannot produce identity', async () => {
  const f = fixture();
  const denied = f.auth.start({ mode: 'login' });
  assert.equal(await f.auth.callback(new URL(denied.authorizationUrl).searchParams.get('state')!, '', true), false);
  assert.equal(f.auth.poll(denied.pollToken).status, 'failed');
  const canceled = f.auth.start({ mode: 'login' });
  f.auth.cancel(canceled.pollToken);
  assert.equal(f.auth.poll(canceled.pollToken).status, 'expired');
  assert.equal(await f.auth.callback(new URL(canceled.authorizationUrl).searchParams.get('state')!, 'code', false), false);
  const expired = f.auth.start({ mode: 'login' });
  f.advance(5 * 60_000 + 1);
  assert.equal(f.auth.poll(expired.pollToken).status, 'expired');
  assert.equal(await f.auth.callback(new URL(expired.authorizationUrl).searchParams.get('state')!, 'code', false), false);
});

it('Google-only API rejects demo login and legacy sessions; OAuth requires age, consent and provider subject', async () => {
  const f = fixture();
  const store = new Store(null);
  const dir = mkdtempSync(join(tmpdir(), 'reanderly-oauth-'));
  const { app } = createApp({ store, gpu: new MockGpuProvider(), storage: new LocalDiskStorage(dir), email: new OutboxEmail(null), authMode: 'google', googleAuth: f.auth, devCodes: true });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const call = async (method: string, path: string, body?: unknown, token?: string) => {
      const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json() };
    };
    const login = async (mode: 'signup' | 'login', claims: Record<string, unknown> = {}) => {
      const r = await call('POST', '/auth/google/start', { mode, dob: '1996-05-10', consents: { service: true }, sample: true });
      assert.equal(r.status, 200);
      const url = new URL(r.data.authorizationUrl);
      f.claims(url, claims);
      const cb = await fetch(base + '/auth/google/callback?state=' + encodeURIComponent(url.searchParams.get('state')!) + '&code=test-code');
      assert.equal(cb.status, 200);
      assert.ok(!(await cb.text()).includes(r.data.pollToken));
      return call('POST', '/auth/google/poll', { pollToken: r.data.pollToken });
    };
    assert.deepEqual((await call('GET', '/auth/options')).data, { google: true, demoEmail: false });
    assert.equal((await call('POST', '/auth/signup', {})).status, 403);
    assert.equal((await call('POST', '/auth/login', {})).status, 403);
    assert.equal((await call('POST', '/auth/verify', {})).status, 403);
    assert.equal((await call('POST', '/auth/google/start', { mode: 'signup', dob: '2014-01-01', consents: { service: true } })).status, 403);
    assert.equal((await call('POST', '/auth/google/start', { mode: 'signup', dob: '1996-05-10', consents: {} })).status, 400);
    assert.equal((await login('login')).status, 404);
    const signed = await login('signup');
    assert.equal(signed.status, 200);
    assert.equal(store.db.users[0].googleSub, 'stable-google-user');
    assert.equal(store.db.projects.length, 0, 'Google-only mode must not populate fake projects');
    assert.ok(!JSON.stringify(store.db).includes('1996-05-10'));
    assert.equal(store.db.consents.filter(x => x.purpose === 'service' && x.granted).length, 1);
    assert.equal((await call('GET', '/me', undefined, signed.data.token)).status, 200);
    assert.equal((await call('POST', '/me/email', { email: 'other@example.test' }, signed.data.token)).status, 403);
    const signedAgain = await login('login');
    assert.equal(signedAgain.data.user.id, signed.data.user.id);
    assert.equal(store.db.users.length, 1);
    assert.equal((await login('signup', { sub: 'different-provider-user' })).status, 409, 'no linking by email');
    const legacyToken = 'a'.repeat(48);
    store.db.tokens[legacyToken] = store.db.users[0].id;
    assert.equal((await call('GET', '/me', undefined, legacyToken)).status, 401);
    assert.equal((await call('POST', '/auth/logout', {}, signed.data.token)).status, 200);
    assert.equal((await call('GET', '/me', undefined, signed.data.token)).status, 401);
    assert.equal(store.db.tokenExpiresAt?.[signed.data.token], undefined);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});
