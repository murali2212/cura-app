import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const TTL = 5 * 60_000;
const MAX_FLOWS = 128;
const random = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('base64url');

export interface GoogleIdentity { sub: string; email: string; name: string }
export interface SignupDetails { consents: Record<string, boolean>; lang: 'en' | 'hi'; sample: boolean }
export type GoogleIntent = { mode: 'login' } | { mode: 'signup'; details: SignupDetails };
export interface GoogleAuthConfig { clientId: string; clientSecret: string; redirectUri: string }
type Status =
  | { status: 'pending' }
  | { status: 'processing' }
  | { status: 'failed'; error: string }
  | { status: 'complete'; identity: GoogleIdentity; intent: GoogleIntent };
type Flow = { state: string; pollKey: string; verifier: string; nonce: string; expiresAt: number; intent: GoogleIntent; result: Status };

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid Google response');
  return value as Record<string, unknown>;
}
function decode(segment: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new Error('Invalid Google token');
  return object(JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')));
}

export class GoogleAuth {
  private flows = new Map<string, Flow>();
  private keys: { expiry: number; keys: Record<string, unknown>[] } | null = null;
  constructor(readonly config: GoogleAuthConfig, private readonly request: typeof fetch = fetch, private readonly clock = Date.now) {
    const redirect = new URL(config.redirectUri);
    const local = redirect.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
    if (!(redirect.protocol === 'https:' || local) || redirect.username || redirect.password || redirect.search || redirect.hash || redirect.pathname !== '/auth/google/callback') {
      throw new Error('GOOGLE_REDIRECT_URI must be an HTTPS callback or HTTP loopback callback ending in /auth/google/callback');
    }
    if (!(config.clientId.trim() && config.clientSecret.trim())) throw new Error('Google OAuth credentials are incomplete');
  }

  private prune() {
    const at = this.clock();
    for (const [key, f] of this.flows) if (f.expiresAt <= at) this.flows.delete(key);
  }

  start(intent: GoogleIntent) {
    this.prune();
    if (this.flows.size >= MAX_FLOWS) throw new Error('Too many pending sign-ins; try again shortly.');
    const pollToken = random();
    const f: Flow = { state: random(), pollKey: digest(pollToken), verifier: random(), nonce: random(), expiresAt: this.clock() + TTL, intent, result: { status: 'pending' } };
    this.flows.set(f.pollKey, f);
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: this.config.clientId, redirect_uri: this.config.redirectUri, response_type: 'code',
      scope: 'openid email profile', state: f.state, nonce: f.nonce, code_challenge: digest(f.verifier),
      code_challenge_method: 'S256', prompt: 'select_account'
    }).toString();
    return { pollToken, authorizationUrl: url.toString(), expiresIn: TTL / 1000 };
  }

  async callback(state: string, code: string, denied: boolean): Promise<boolean> {
    this.prune();
    const f = [...this.flows.values()].find(x => x.state === state);
    if (!f || f.result.status !== 'pending') return false;
    f.result = { status: 'processing' };
    if (denied || !code) {
      f.result = { status: 'failed', error: 'Google sign-in was canceled or declined.' };
      return false;
    }
    try {
      const response = await this.request(TOKEN_URL, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
        body: new URLSearchParams({
          code, client_id: this.config.clientId, client_secret: this.config.clientSecret,
          redirect_uri: this.config.redirectUri, grant_type: 'authorization_code', code_verifier: f.verifier
        })
      });
      if (!response.ok) throw new Error('Token exchange failed');
      const tokens = object(await response.json());
      if (typeof tokens.id_token !== 'string') throw new Error('Missing ID token');
      const identity = await this.validateIdToken(tokens.id_token, f.nonce);
      if (this.flows.get(f.pollKey) !== f || f.expiresAt <= this.clock()) return false;
      f.result = { status: 'complete', identity, intent: f.intent };
      return true;
    } catch {
      f.result = { status: 'failed', error: 'Google could not verify this sign-in. Please try again.' };
      return false;
    }
  }

  poll(pollToken: unknown): Status | { status: 'expired' } {
    this.prune();
    if (typeof pollToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(pollToken)) return { status: 'expired' };
    const key = digest(pollToken);
    const flow = this.flows.get(key);
    if (!flow) return { status: 'expired' };
    if (flow.result.status === 'complete' || flow.result.status === 'failed') this.flows.delete(key);
    return flow.result;
  }

  cancel(pollToken: unknown) {
    if (typeof pollToken === 'string' && /^[A-Za-z0-9_-]{43}$/.test(pollToken)) this.flows.delete(digest(pollToken));
  }

  private async publicKeys(force: boolean) {
    if (!force && this.keys && this.keys.expiry > this.clock()) return this.keys.keys;
    const res = await this.request(KEYS_URL, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('Could not retrieve identity keys');
    const body = object(await res.json());
    if (!Array.isArray(body.keys)) throw new Error('Missing identity keys');
    const keys = body.keys.map(object);
    // Cached briefly; a key rotation on an unknown kid causes one refresh.
    const cache = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] || 300);
    this.keys = { keys, expiry: this.clock() + Math.min(cache, 3600) * 1000 };
    return keys;
  }

  private async validateIdToken(jwt: string, nonce: string): Promise<GoogleIdentity> {
    if (jwt.length > 16384) throw new Error('Invalid Google token');
    const parts = jwt.split('.');
    if (parts.length !== 3) throw new Error('Invalid Google token');
    const [header, payload, signature] = parts;
    const h = decode(header), c = decode(payload);
    if (h.alg !== 'RS256' || typeof h.kid !== 'string' || !/^[A-Za-z0-9_-]+$/.test(signature)) throw new Error('Invalid Google signature algorithm');
    const match = (keys: Record<string, unknown>[]) => keys.find(k => k.kid === h.kid && k.kty === 'RSA' && (k.alg === undefined || k.alg === 'RS256') && (k.use === undefined || k.use === 'sig') && typeof k.n === 'string' && typeof k.e === 'string');
    const jwk = match(await this.publicKeys(false)) ?? match(await this.publicKeys(true));
    if (!jwk) throw new Error('Unknown Google key');
    const key = createPublicKey({ key: { kty: 'RSA', n: jwk.n as string, e: jwk.e as string }, format: 'jwk' });
    if (!verify('RSA-SHA256', Buffer.from(header + '.' + payload), key, Buffer.from(signature, 'base64url'))) throw new Error('Invalid Google signature');
    const now = Math.floor(this.clock() / 1000);
    // Google currently returns a single audience. Deliberately require this app.
    if (!['accounts.google.com', 'https://accounts.google.com'].includes(String(c.iss)) ||
      c.aud !== this.config.clientId || (c.azp !== undefined && c.azp !== this.config.clientId) ||
      typeof c.exp !== 'number' || c.exp <= now ||
      typeof c.iat !== 'number' || c.iat > now + 60 || c.iat < now - 600 ||
      c.nonce !== nonce || c.email_verified !== true ||
      typeof c.sub !== 'string' || !c.sub || c.sub.length > 255 ||
      typeof c.email !== 'string' || c.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new Error('Invalid Google claims');
    return { sub: c.sub, email: c.email.toLowerCase(), name: typeof c.name === 'string' ? c.name.trim().slice(0, 80) : c.email.split('@')[0].slice(0, 80) };
  }
}

export function makeGoogleAuthFromEnv(env = process.env, request = fetch): GoogleAuth | undefined {
  const clientId = env.GOOGLE_CLIENT_ID || '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET || '';
  const redirectUri = env.GOOGLE_REDIRECT_URI || '';
  if (!clientId && !clientSecret && !redirectUri) return undefined;
  if (!clientId || !clientSecret || !redirectUri) throw new Error('Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI together.');
  return new GoogleAuth({ clientId, clientSecret, redirectUri }, request);
}
