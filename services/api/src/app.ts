import { createHash, randomInt } from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Engine, LaunchError, MIN_LAUNCH_MINUTES } from './engine.ts';
import { eraseUser } from './erase.ts';
import { policyManifest, listPolicyAcknowledgements, recordPolicyAcknowledgement, PolicyAcknowledgementError } from './policies.ts';
import { MIN_AGE, NOTICE_VERSION, PURPOSES, ageOn, notice, purposes, type Lang } from './privacy.ts';
import type { EmailProvider } from './providers/email.ts';
import type { GpuProvider } from './providers/gpu.ts';
import type { GoogleAuth, GoogleIntent } from './providers/google-auth.ts';
import { MockPayments, type PaymentEvent, type PaymentProvider } from './providers/payments.ts';
import { cleanPath, type StorageProvider } from './providers/storage.ts';
import { removeSample, seedSample } from './seed.ts';
import { APPS, Store, StoreUnavailable, id, now, token } from './store.ts';
import type { ConsentPurpose, Project, User } from './types.ts';

const DEFAULT_SETTINGS = {
  intro: true, sound: true, boot: true, minToTray: true, overlay: false,
  idleStop: true, warnLowCredit: true,
  resolution: '2560 × 1440', fps: '60 fps', quality: 'Auto', region: 'Mumbai',
  driveLetter: 'D:', connectDrive: true, offlineCopies: false,
  nRender: true, nAutoStop: true, nLowCredit: true
};
const TOPUPS = [20000, 50000, 100000, 200000];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const codeHash = (c: string) => createHash('sha256').update(c).digest('hex');

const sessionKey = (value: string) => createHash('sha256').update(value).digest('hex');

type Authed = Request & { user: User };
export interface AppOptions {
  store: Store;
  gpu: GpuProvider;
  storage: StorageProvider;
  email: EmailProvider;
  payments?: PaymentProvider;
  /** Show one-time codes in the API reply. Only while email is the local outbox. */
  devCodes?: boolean;
  /** Google-only mode fails closed, even when OAuth credentials are absent. */
  authMode?: 'demo' | 'google';
  googleAuth?: GoogleAuth;
}

export function createApp(opts: AppOptions) {
  const { store, gpu, storage, email } = opts;
  const payments: PaymentProvider = opts.payments ?? new MockPayments();
  const engine = new Engine(store, gpu);
  const db = store.db;
  const app = express();
  const requests = new Map<string, Set<Promise<void>>>();
  const erasures = new Map<string, Promise<void>>();
  const eraseAccount = (userId: string, reason: string) => {
    const running = erasures.get(userId);
    if (running) return running;
    const user = db.users.find(u => u.id === userId);
    if (!user) return Promise.resolve();
    if (!user.erasureRequestedAt) {
      user.erasureRequestedAt = now();
      store.save();
    }
    const task = Promise.all(requests.get(userId) ?? []).then(() => {
      store.assertAvailable();
      return eraseUser(store, engine, storage, userId, reason);
    }).finally(() => erasures.delete(userId));
    erasures.set(userId, task);
    return task;
  };

  const wrap = (fn: (req: Authed, res: Response) => Promise<unknown> | unknown, allowDuringErasure = false) =>
    async (req: Request, res: Response, next: NextFunction) => {
      const authed = req as Authed;
      const user = authed.user;
      let release: (() => void) | undefined;
      try {
        store.assertAvailable();
        if (user && !allowDuringErasure) {
          if (user.erasureRequestedAt || !db.users.includes(user)) {
            return res.status(409).json({ error: 'Account deletion is pending.', code: 'erasure_pending' });
          }
          let active = requests.get(user.id);
          if (!active) requests.set(user.id, active = new Set());
          let resolveOperation!: () => void;
          const operation = new Promise<void>(resolve => { resolveOperation = resolve; });
          active.add(operation);
          release = () => {
            active.delete(operation);
            if (!active.size) requests.delete(user.id);
            resolveOperation();
          };
        }
        await fn(authed, res);
      } catch (error) {
        next(error);
      } finally {
        release?.();
      }
    };
  app.use(cors({ origin: [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, 'null'] }));
  app.use((_req, _res, next) => {
    store.assertAvailable();
    next();
  });
  app.post('/payments/webhook', express.text({ type: '*/*', limit: '64kb' }), wrap(async (req, res) => {
    // Only the explicit mock uses this synthetic webhook format. Sandbox links are reconciled by authenticated API read-back.
    if (!(payments instanceof MockPayments)) return res.status(404).json({ error: 'Webhook not enabled' });
    if (!payments.verify(String(req.body || ''), String(req.header('x-razorpay-signature') || ''))) return res.status(400).json({ error: 'Bad signature' });
    let event: PaymentEvent;
    try { event = JSON.parse(String(req.body)) as PaymentEvent; } catch { return res.status(400).json({ error: 'Invalid event' }); }
    if (!event || typeof event.orderId !== 'string' || typeof event.paymentId !== 'string' || !Number.isSafeInteger(event.amount) || !['captured', 'failed'].includes(event.status)) return res.status(400).json({ error: 'Invalid event' });
    applyPayment(event);
    res.json({ ok: true });
  }));
  const parseJson = express.json({ limit: '1mb' });
  app.use((req, res, next) => {
    if (req.method === 'PUT' && /^\/drive\/file\/?$/i.test(req.path)) return next();
    return parseJson(req, res, next);
  });

  const authMode = opts.authMode ?? 'demo';
  const google = opts.googleAuth;
  const latestConsent = (userId: string, purpose: ConsentPurpose) => db.consents.find((c) => c.userId === userId && c.purpose === purpose);
  const issue = (userId: string) => {
    const t = token();
    const key = sessionKey(t);
    db.tokens[key] = userId;
    (db.tokenExpiresAt ??= {})[key] = new Date(Date.now() + 12 * 3600_000).toISOString();
    return t;
  };
  const authedUser = (req: Request) => {
    const t = req.header('authorization')?.match(/^Bearer ([a-f0-9]{48})$/)?.[1];
    if (!t) return undefined;
    const hash = sessionKey(t);
    const key = Object.hasOwn(db.tokens, hash) ? hash : t;
    if (!Object.hasOwn(db.tokens, key)) return undefined;
    const expiry = db.tokenExpiresAt?.[key];
    const user = db.users.find(u => u.id === db.tokens[key]);
    if ((expiry && (!Number.isFinite(Date.parse(expiry)) || Date.parse(expiry) <= Date.now())) || (authMode === 'google' && (!expiry || !user?.googleSub))) {
      delete db.tokens[key];
      if (db.tokenExpiresAt) delete db.tokenExpiresAt[key];
      store.save();
      return undefined;
    }
    if (key === t) {
      db.tokens[hash] = db.tokens[t];
      delete db.tokens[t];
      if (db.tokenExpiresAt && expiry) {
        db.tokenExpiresAt[hash] = expiry;
        delete db.tokenExpiresAt[t];
      }
      store.save();
    }
    return user;
  };

  function sendCode(emailAddr: string, purpose: 'login' | 'email_change', userId?: string) {
    const code = String(randomInt(100000, 1000000));
    db.otps = db.otps.filter((o) => !(o.email === emailAddr && o.purpose === purpose));
    db.otps.push({ email: emailAddr, codeHash: codeHash(code), expires: new Date(Date.now() + 10 * 60000).toISOString(), purpose, userId, tries: 0 });
    email.send(emailAddr, `Your Cura code: ${code}`, `Enter ${code} in Cura. It expires in 10 minutes. If you didn't ask for it, ignore this email.`);
    store.save();
    return opts.devCodes ? { devCode: code } : {};
  }
  function checkCode(emailAddr: string, purpose: 'login' | 'email_change', code: string) {
    const o = db.otps.find((x) => x.email === emailAddr && x.purpose === purpose);
    if (!o || new Date(o.expires) < new Date() || o.tries >= 5) return null;
    o.tries++;
    if (o.codeHash !== codeHash(String(code || '').trim())) { store.save(); return null; }
    db.otps = db.otps.filter((x) => x !== o);
    return o;
  }

  /** Credit a verified payment exactly once, for exactly the ordered amount. */
  function applyPayment(e: PaymentEvent) {
    const o = db.orders.find((x) => x.id === e.orderId);
    if (!o || (o.provider ?? 'mock') !== payments.name || db.processedPayments.includes(e.paymentId) || e.amount !== o.amount || o.status !== 'created') return;
    if (e.status === 'captured') {
      o.status = 'paid'; o.paymentId = e.paymentId;
      engine.addTxn(o.userId, `Credits added · ${o.method}`, o.amount, payments.simulated);
      engine.notify(o.userId, 'payment', 'Credits added', `₹${(o.amount / 100).toLocaleString('en-IN')} added to your wallet${payments.simulated ? ' (simulated payment)' : ''}.`);
    } else if (e.status === 'failed') {
      o.status = 'failed';
      engine.notify(o.userId, 'payment', 'Payment failed', 'No money was taken and no credits were added. You can try again.');
    } else return;
    db.processedPayments.push(e.paymentId);
    store.save();
  }

  // ---- public ---------------------------------------------------------
  app.get('/health', (_q, res) => res.set('Cache-Control', 'no-store').json({ ok: true, gpu: gpu.name, gpuSimulated: gpu.simulated !== false, launchAvailable: !gpu.launchBlockReason, launchBlockReason: gpu.launchBlockReason ?? null, rendersAvailable: gpu.supportsRender !== false, storage: storage.name, payments: payments.name, paymentSimulated: payments.simulated, authMode, googleConfigured: !!google, policyStatus: policyManifest().status, publicLaunchReady: false }));
  app.get('/policies', (_q, res) => res.json(policyManifest()));
  app.get('/privacy/notice', (req, res) => res.json(notice(req.query.lang === 'hi' ? 'hi' : 'en')));
  app.get('/apps', (_q, res) => res.json(gpu.launchBlockReason ? APPS.map(a => a.status === 'available' ? { ...a, status: 'coming_soon', ratePerHour: null } : a) : APPS));

  app.get('/auth/options', (_req, res) => res.set('Cache-Control', 'no-store').json({ google: !!google, demoEmail: authMode === 'demo' }));

  app.post('/auth/google/start', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!google) return res.status(503).json({ error: 'Google sign-in is not configured on this service.' });
    const mode = req.body?.mode;
    let intent: GoogleIntent;
    if (mode === 'login') intent = { mode };
    else if (mode === 'signup') {
      const age = ageOn(String(req.body?.dob || ''));
      if (age === null) return res.status(400).json({ error: 'Please enter your date of birth.' });
      if (age < MIN_AGE) return res.status(403).json({ error: `Reanderly is only for people aged ${MIN_AGE} or older.`, code: 'underage' });
      const given = req.body?.consents ?? {};
      if (given.service !== true) return res.status(400).json({ error: 'Please read and accept the privacy notice.', code: 'consent_required' });
      // The date of birth is discarded, never included in the OAuth state or account.
      const consents = Object.fromEntries(PURPOSES.map(p => [p.id, given[p.id] === true]));
      intent = { mode, details: { consents, sample: authMode === 'demo' && req.body?.sample === true, lang: req.body?.lang === 'hi' ? 'hi' : 'en' } };
    } else return res.status(400).json({ error: 'Choose sign in or account creation.' });
    try { return res.json(google.start(intent)); }
    catch { return res.status(429).json({ error: 'Too many sign-in requests. Please try again shortly.' }); }
  }));

  app.get('/auth/google/callback', wrap(async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    const str = (v: unknown) => typeof v === 'string' ? v : '';
    const ok = !!google && await google.callback(str(req.query.state), str(req.query.code), !!req.query.error);
    // No token, user details, or callback query are reflected to the browser.
    return res.status(ok ? 200 : 400).type('html').send(ok
      ? '<!doctype html><title>Reanderly sign-in</title><h1>Google verification is complete</h1><p>Return to Reanderly to finish signing in. You may close this tab.</p>'
      : '<!doctype html><title>Reanderly sign-in</title><h1>Sign-in could not be completed</h1><p>Return to Reanderly and try again.</p>');
  }));

  app.post('/auth/google/cancel', wrap((req, res) => {
    google?.cancel(req.body?.pollToken);
    return res.set('Cache-Control', 'no-store').json({ ok: true });
  }));

  app.post('/auth/google/poll', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!google) return res.status(503).json({ error: 'Google sign-in is not configured.' });
    const result = google.poll(req.body?.pollToken);
    if (result.status === 'pending' || result.status === 'processing') return res.json({ status: 'pending' });
    if (result.status === 'expired') return res.status(410).json({ error: 'Google sign-in expired. Try again.' });
    if (result.status === 'failed') return res.status(400).json({ error: result.error });
    const { identity, intent } = result;
    let user = db.users.find(u => u.googleSub === identity.sub);
    if (db.users.some(u => u.email === identity.email && u.id !== user?.id)) {
      // Do not silently link a Google ID to a legacy/demo account with the same email.
      return res.status(409).json({ error: 'An existing account uses this email. Contact support for secure migration.' });
    }
    if (!user) {
      if (intent.mode !== 'signup') return res.status(404).json({ error: 'No Reanderly account is linked to this Google account. Create an account first.' });
      const { consents, lang, sample } = intent.details;
      user = { id: id(), googleSub: identity.sub, name: identity.name || 'Google user', email: identity.email, adultDeclaredAt: now(), createdAt: now(), lastActiveAt: now(), lang };
      db.users.push(user);
      db.wallets[user.id] = 0;
      db.settings[user.id] = { ...DEFAULT_SETTINGS };
      for (const p of PURPOSES) db.consents.unshift({ id: id(), userId: user.id, purpose: p.id, granted: consents[p.id] === true, noticeVersion: NOTICE_VERSION, at: now(), via: 'signup' });
      if (sample) await seedSample(db, user.id, user.name, user.email, storage);
    } else {
      user.email = identity.email; // same verified provider subject; never link by email alone
      user.lastActiveAt = now();
      user.inactivityWarnedAt = undefined;
    }
    const t = issue(user.id);
    store.save();
    return res.json({ status: 'complete', token: t, user });
  }));

  app.post('/auth/signup', wrap(async (req, res) => {
    if (authMode !== 'demo') return res.status(403).json({ error: 'Use Google sign-in to create an account.' });
    const { name, email: em, dob, consents, sample, lang } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 80);
    const cleanEmail = String(em || '').trim().toLowerCase();
    if (!cleanName) return res.status(400).json({ error: 'Please enter your name.' });
    if (!EMAIL_RE.test(cleanEmail)) return res.status(400).json({ error: 'Please enter a valid email.' });
    const age = ageOn(String(dob || ''));
    if (age === null) return res.status(400).json({ error: 'Please enter your date of birth.' });
    // DPDP s.9: no verifiable parental consent flow, so under-18s cannot sign up.
    if (age < MIN_AGE) return res.status(403).json({ error: `Cura is only for people aged ${MIN_AGE} or older.`, code: 'underage' });
    const given = (consents || {}) as Record<string, boolean>;
    if (given.service !== true) return res.status(400).json({ error: 'You need to agree to the privacy notice to create an account.', code: 'consent_required' });
    if (db.users.some((u) => u.email === cleanEmail)) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    const user: User = { id: id(), name: cleanName, email: cleanEmail, adultDeclaredAt: now(), createdAt: now(), lastActiveAt: now(), lang: lang === 'hi' ? 'hi' : 'en' };
    db.users.push(user);
    db.wallets[user.id] = 0;
    db.settings[user.id] = { ...DEFAULT_SETTINGS };
    for (const p of PURPOSES) db.consents.unshift({ id: id(), userId: user.id, purpose: p.id, granted: given[p.id] === true, noticeVersion: NOTICE_VERSION, at: now(), via: 'signup' });
    if (sample !== false) await seedSample(db, user.id, cleanName, cleanEmail, storage);
    const t = issue(user.id);
    store.save();
    res.status(201).json({ token: t, user });
  }));

  // Sign-in by a one-time code sent to the email. Real email: Amazon SES.
  app.post('/auth/login', wrap((req, res) => {
    if (authMode !== 'demo') return res.status(403).json({ error: 'Use Google sign-in.' });
    const e = String(req.body?.email || '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === e);
    if (!user) return res.status(404).json({ error: 'No account with this email. Create one instead.' });
    if (user.googleSub) return res.status(403).json({ error: 'Use Google sign-in for this account.' });
    res.json({ sent: true, ...sendCode(e, 'login', user.id) });
  }));
  app.post('/auth/verify', wrap((req, res) => {
    if (authMode !== 'demo') return res.status(403).json({ error: 'Use Google sign-in.' });
    const e = String(req.body?.email || '').trim().toLowerCase();
    const o = checkCode(e, 'login', req.body?.code);
    const user = o && db.users.find((u) => u.email === e);
    if (!user || user.googleSub) return res.status(400).json({ error: 'That code is wrong or has expired.' });
    const t = issue(user.id);
    store.save();
    res.json({ token: t, user });
  }));

  app.post('/grievances', wrap((req, res) => {
    const { email: em, subject, body } = req.body || {};
    if (!em || !subject || !body) return res.status(400).json({ error: 'Email, subject and details are required.' });
    const uid = authedUser(req)?.id ?? null;
    const days = 30;
    const g = { id: id(), ticket: 'CUR-' + String(db.grievances.length + 1001), userId: uid, email: String(em).slice(0, 200), subject: String(subject).slice(0, 200), body: String(body).slice(0, 5000), at: now(), dueAt: new Date(Date.now() + days * 86400000).toISOString(), status: 'open' as const };
    db.grievances.push(g);
    email.send(g.email, `Cura privacy complaint ${g.ticket} received`, `We received your complaint "${g.subject}". The Grievance Officer will reply by ${g.dueAt.slice(0, 10)}.`);
    store.save();
    res.status(201).json({ id: g.id, ticket: g.ticket, dueAt: g.dueAt, message: `Received as ticket ${g.ticket}. The Grievance Officer will reply within 30 days.` });
  }));

  // ---- signed in --------------------------------------------------------
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const user = authedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    if (Date.now() - new Date(user.lastActiveAt || 0).getTime() > 3600000) { user.lastActiveAt = now(); user.inactivityWarnedAt = undefined; store.save(); }
    (req as Authed).user = user;
    next();
  });

  app.post('/auth/logout', wrap((req, res) => {
    const key = sessionKey(req.header('authorization')!.slice('Bearer '.length));
    delete db.tokens[key];
    if (db.tokenExpiresAt) delete db.tokenExpiresAt[key];
    store.save();
    res.json({ ok: true });
  }, true));

  app.get('/me', wrap((req, res) => res.json({ user: req.user, balance: engine.balance(req.user.id), settings: db.settings[req.user.id] }), true));

  app.patch('/me', wrap((req, res) => {
    const { name, lang } = req.body || {};
    if (name !== undefined) req.user.name = String(name).trim().slice(0, 80) || req.user.name;
    if (lang === 'en' || lang === 'hi') req.user.lang = lang;
    store.save();
    res.json({ user: req.user });
  }));
  // Changing email needs a code sent to the new address (DPDP s.12, and no account takeover).
  app.post('/me/email', wrap((req, res) => {
    if (req.user.googleSub || authMode !== 'demo') return res.status(403).json({ error: 'Change your email through your Google account; it will update at your next sign-in.' });
    const e = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(e)) return res.status(400).json({ error: 'Please enter a valid email.' });
    if (db.users.some((u) => u.email === e)) return res.status(409).json({ error: 'That email is already used.' });
    res.json({ sent: true, ...sendCode(e, 'email_change', req.user.id) });
  }));
  app.post('/me/email/verify', wrap((req, res) => {
    if (req.user.googleSub || authMode !== 'demo') return res.status(403).json({ error: 'Change your email through your Google account.' });
    const e = String(req.body?.email || '').trim().toLowerCase();
    const o = checkCode(e, 'email_change', req.body?.code);
    if (!o || o.userId !== req.user.id) return res.status(400).json({ error: 'That code is wrong or has expired.' });
    req.user.email = e;
    store.save();
    res.json({ user: req.user });
  }));

  app.patch('/settings', wrap((req, res) => {
    const s = db.settings[req.user.id];
    for (const [k, v] of Object.entries(req.body || {})) if (k in DEFAULT_SETTINGS && typeof v === typeof (DEFAULT_SETTINGS as Record<string, unknown>)[k]) s[k] = v as never;
    store.save();
    res.json(s);
  }));

  app.get('/status', wrap((req, res) => {
    const s = engine.running(req.user.id);
    const bal = engine.balance(req.user.id);
    const rate = s?.ratePerHour ?? APPS[0].ratePerHour!;
    res.json({
      balance: bal,
      minutesLeft: Math.floor(bal / (rate / 60)),
      lowCredit: bal < (rate * MIN_LAUNCH_MINUTES) / 60,
      session: s ? { ...s, app: APPS.find((a) => a.id === s.appId)?.name, project: db.projects.find((p) => p.id === s.projectId)?.name ?? null } : null,
      lastStopped: (() => { const l = db.sessions.filter((x) => x.userId === req.user.id && x.state === 'stopped' && x.endedAt).sort((a, b) => b.endedAt!.localeCompare(a.endedAt!))[0]; return l ? { ...l, app: APPS.find((a) => a.id === l.appId)?.name } : null; })(),
      rendering: db.renders.filter((r) => r.userId === req.user.id && (r.state === 'rendering' || r.state === 'queued')).map((r) => r.done).join(','),
      unread: db.notices.filter((n) => n.userId === req.user.id && !n.read).length,
      alerts: db.notices.filter((n) => n.userId === req.user.id && !n.read && (n.kind === 'breach' || n.kind === 'inactivity'))
    });
  }));

  // ---- notifications ------------------------------------------------------
  app.get('/notifications', wrap((req, res) => res.json(db.notices.filter((n) => n.userId === req.user.id).slice(0, 50))));
  app.post('/notifications/read', wrap((req, res) => {
    for (const n of db.notices) if (n.userId === req.user.id && (!req.body?.id || n.id === req.body.id)) n.read = true;
    store.save();
    res.json({ ok: true });
  }));

  // ---- search ---------------------------------------------------------------
  app.get('/search', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!q) return res.json([]);
    const uid = req.user.id;
    const out: { kind: string; title: string; sub: string; projectId?: string; path?: string }[] = [];
    const hit = (s: string) => s.toLowerCase().includes(q);
    for (const p of db.projects.filter((x) => x.userId === uid)) {
      const app = APPS.find((a) => a.id === p.appId)?.name ?? '';
      if (hit(p.name) || hit(p.description) || hit(app)) out.push({ kind: 'Project', title: p.name, sub: app + ' · ' + p.description.slice(0, 80), projectId: p.id });
      for (const v of p.versions) if (hit(v.note) || hit(v.id)) out.push({ kind: 'Version', title: `${v.id} · ${v.note}`, sub: p.name, projectId: p.id });
    }
    for (const r of db.renders.filter((x) => x.userId === uid)) if (hit(r.name)) out.push({ kind: 'Render', title: r.name, sub: (db.projects.find((p) => p.id === r.projectId)?.name ?? '') + ' · ' + r.state, projectId: r.projectId });
    for (const f of await storage.walk(uid)) if (hit(f.name)) {
      const proj = db.projects.find((p) => p.userId === uid && f.path.startsWith('Projects/' + p.name + '/'));
      out.push({ kind: f.isFolder ? 'Folder' : 'File', title: f.name, sub: 'D:\\' + f.path.replace(/\//g, '\\'), path: f.path, projectId: proj?.id });
    }
    res.json(out.slice(0, 40));
  }));

  // ---- projects ---------------------------------------------------------
  const mine = (req: Authed) => db.projects.filter((p) => p.userId === req.user.id).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const proj = (req: Authed) => db.projects.find((p) => p.id === req.params.id && p.userId === req.user.id);

  app.get('/projects', wrap((req, res) => res.json(mine(req))));
  app.post('/projects', wrap(async (req, res) => {
    const name = String(req.body?.name || '').trim().replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
    const appId = String(req.body?.appId || 'blender');
    if (!name) return res.status(400).json({ error: 'Give the project a name.' });
    if (!APPS.some((a) => a.id === appId && a.status === 'available')) return res.status(400).json({ error: 'Pick Blender or DaVinci Resolve.' });
    if (mine(req).some((p) => p.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'You already have a project with this name.' });
    const p: Project = { id: id(), userId: req.user.id, name, appId, description: String(req.body?.description || '').slice(0, 400), cover: null, showTitleOnCover: true, preview: null, openedAt: now(), sizeBytes: 0, files: 0, minutesUsed: 0, spent: 0, monthlyLimit: 300000, versions: [], people: [{ name: req.user.name + ' (you)', email: req.user.email, role: 'Owner' }] };
    db.projects.push(p);
    await storage.mkdir(req.user.id, 'Projects/' + name);
    store.save();
    res.status(201).json(p);
  }));
  app.get('/projects/:id', wrap((req, res) => { const p = proj(req); return p ? res.json(p) : res.status(404).json({ error: 'Not found' }); }));
  app.patch('/projects/:id', wrap((req, res) => {
    const p = proj(req);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {};
    if (b.name !== undefined) p.name = String(b.name).trim().slice(0, 60) || p.name;
    if (b.description !== undefined) p.description = String(b.description).slice(0, 400);
    if (b.cover !== undefined) p.cover = b.cover === null ? null : Math.max(0, Math.min(5, Number(b.cover) | 0));
    if (b.showTitleOnCover !== undefined) p.showTitleOnCover = !!b.showTitleOnCover;
    if (b.monthlyLimit !== undefined) p.monthlyLimit = Math.max(0, Number(b.monthlyLimit) | 0);
    store.save();
    res.json(p);
  }));
  app.delete('/projects/:id', wrap((req, res) => {
    const p = proj(req);
    if (!p) return res.status(404).json({ error: 'Not found' });
    db.projects.splice(db.projects.indexOf(p), 1);
    store.save();
    res.json({ ok: true, note: 'Files stay in Cloud Drive.' });
  }));
  app.post('/projects/:id/versions', wrap((req, res) => {
    const p = proj(req);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const v = { id: 'v' + (Math.max(0, ...p.versions.map((x) => Number(x.id.slice(1)) || 0)) + 1), note: String(req.body?.note || 'Saved version').slice(0, 120), at: now(), sizeBytes: p.sizeBytes };
    p.versions.unshift(v);
    store.save();
    res.status(201).json(v);
  }));
  app.post('/sample/remove', wrap(async (req, res) => { const n = await removeSample(db, req.user.id, storage); store.save(); res.json({ removed: n }); }));
  app.post('/sample/add', wrap(async (req, res) => {
    if (db.projects.some((p) => p.userId === req.user.id && p.sample)) return res.status(409).json({ error: 'Sample projects are already there.' });
    await seedSample(db, req.user.id, req.user.name, req.user.email, storage, false); // never adds credit
    store.save();
    res.json({ ok: true });
  }));

  // ---- provider readiness (read-only) ----------------------------------
  app.get('/infrastructure/preflight', wrap(async (_req, res) => {
    if (!gpu.preflight) return res.json({ provider: gpu.name, simulated: gpu.simulated !== false, reachable: null, launchAvailable: !gpu.launchBlockReason });
    try { return res.json({ provider: gpu.name, simulated: false, ...(await gpu.preflight()), launchAvailable: !gpu.launchBlockReason, blocker: gpu.launchBlockReason ?? null }); }
    catch { return res.status(503).json({ error: 'Provider preflight is unavailable. No machine was created.' }); }
  }));

  // ---- sessions ---------------------------------------------------------
  app.post('/sessions', wrap(async (req, res) => {
    const { requestId, projectId = null } = req.body ?? {};
    if ((requestId !== undefined && (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId))) ||
        (projectId !== null && typeof projectId !== 'string')) {
      return res.status(400).json({ error: 'Invalid run request.' });
    }
    try {
      const s = await engine.launch(req.user.id, String(req.body?.appId), projectId, requestId);
      res.status(201).json(s);
    } catch (e) {
      if (e instanceof LaunchError) return res.status(409).json({ error: e.message, code: e.code });
      throw e;
    }
  }));
  const sess = (req: Authed) => db.sessions.find((x) => x.id === req.params.id && x.userId === req.user.id);
  app.post('/sessions/:id/stop', wrap(async (req, res) => {
    const s = sess(req);
    if (!s) return res.status(404).json({ error: 'Not found' });
    await engine.stop(s);
    res.json(s);
  }));
  app.post('/sessions/:id/heartbeat', wrap((req, res) => {
    const s = sess(req);
    if (!s || s.state === 'stopped') return res.status(404).json({ error: 'Not running' });
    engine.heartbeat(s, req.body?.idleSeconds);
    res.json({ ok: true });
  }));
  app.get('/sessions', wrap((req, res) => res.json(db.sessions.filter((s) => s.userId === req.user.id).slice(0, 100))));

  // ---- renders ----------------------------------------------------------
  app.get('/renders', wrap((req, res) => res.json(db.renders.filter((r) => r.userId === req.user.id).map((r) => ({ ...r, project: db.projects.find((p) => p.id === r.projectId)?.name ?? '—' })))));
  app.post('/renders', wrap((req, res) => {
    if (gpu.supportsRender === false) return res.status(409).json({ error: 'Real cloud render integration is not verified yet.', code: 'provider_not_ready' });
    const p = db.projects.find((x) => x.id === req.body?.projectId && x.userId === req.user.id);
    if (!p) return res.status(400).json({ error: 'Pick a project.' });
    if (p.appId !== 'blender') return res.status(400).json({ error: 'Cloud renders are for Blender projects for now.' });
    const frames = Math.max(1, Math.min(10000, Number(req.body?.frames) | 0));
    const r = { id: id(), userId: req.user.id, projectId: p.id, name: String(req.body?.name || 'Render').slice(0, 60), frames, done: 0, state: 'queued' as const, cost: 0, createdAt: now() };
    db.renders.unshift(r);
    store.save();
    res.status(201).json(r);
  }));
  app.post('/renders/:id/:action', wrap((req, res) => {
    const r = db.renders.find((x) => x.id === req.params.id && x.userId === req.user.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    if (req.params.action === 'rerun' && gpu.supportsRender === false) return res.status(409).json({ error: 'Real cloud render integration is not verified yet.', code: 'provider_not_ready' });
    if (req.params.action === 'cancel' && (r.state === 'queued' || r.state === 'rendering')) r.state = 'cancelled';
    else if (req.params.action === 'rerun' && (r.state === 'failed' || r.state === 'cancelled')) { r.state = 'queued'; r.error = undefined; }
    else return res.status(400).json({ error: 'Not allowed now.' });
    store.save();
    res.json(r);
  }));

  // ---- Cloud Drive --------------------------------------------------------
  app.get('/drive', wrap(async (req, res) => {
    const path = cleanPath(String(req.query.path || ''));
    res.json({ path, entries: await storage.list(req.user.id, path), used: await storage.usage(req.user.id), quota: 50 * 1024 ** 3 });
  }));
  app.post('/drive/folder', wrap(async (req, res) => {
    const path = cleanPath(String(req.body?.path || ''));
    if (!path) return res.status(400).json({ error: 'Folder name needed.' });
    await storage.mkdir(req.user.id, path);
    res.status(201).json({ ok: true });
  }));
  app.put('/drive/file', express.raw({ type: 'application/octet-stream', limit: '200mb' }), wrap(async (req, res) => {
    const contentType = req.header('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/octet-stream') return res.status(415).json({ error: 'Upload must use application/octet-stream.' });
    const path = cleanPath(String(req.query.path || ''));
    if (!path) return res.status(400).json({ error: 'File name needed.' });
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await storage.put(req.user.id, path, buf);
    const p = db.projects.find((x) => x.userId === req.user.id && path.startsWith('Projects/' + x.name + '/'));
    if (p) { p.files += 1; p.sizeBytes += buf.length; store.save(); }
    res.status(201).json({ ok: true });
  }));
  app.get('/drive/file', wrap(async (req, res) => {
    const path = cleanPath(String(req.query.path || ''));
    const buf = await storage.get(req.user.id, path);
    res.setHeader('content-disposition', `attachment; filename="${encodeURIComponent(path.split('/').pop() || 'file')}"`);
    res.type('application/octet-stream').send(buf);
  }));
  app.delete('/drive', wrap(async (req, res) => {
    await storage.remove(req.user.id, cleanPath(String(req.query.path || '')));
    res.json({ ok: true });
  }));

  // ---- wallet & payments ----------------------------------------------------
  app.get('/wallet', wrap((req, res) => res.json({ balance: engine.balance(req.user.id), txns: db.txns.filter((t) => t.userId === req.user.id).slice(0, 200) })));
  const pendingOrders = new Map<string, ReturnType<PaymentProvider['createOrder']>>();
  app.get('/payments/options', wrap((_req, res) => res.json({ provider: payments.name, simulated: payments.simulated, enabled: payments.name !== 'disabled' })));
  app.post('/payments/orders', wrap(async (req, res) => {
    if (payments.name === 'disabled') return res.status(503).json({ error: 'Payments are disabled in this pilot.' });
    if (authMode === 'google' && !listPolicyAcknowledgements(db.policyAcknowledgements ?? [], req.user.id).some(x => x.version === policyManifest().version)) return res.status(409).json({ error: 'Read and acknowledge the draft policies under Settings before opening a test checkout.', code: 'policy_acknowledgement_required' });
    const amount = req.body?.amount;
    if (!TOPUPS.includes(amount)) return res.status(400).json({ error: 'Pick ₹200, ₹500, ₹1,000 or ₹2,000.' });
    const method = ['UPI', 'Card', 'Net banking'].includes(req.body?.method) ? req.body.method : 'UPI';
    const requestId = req.body?.requestId;
    if (payments.name === 'cashfree_sandbox' && (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId))) return res.status(400).json({ error: 'A unique checkout request ID is required.' });
    const intentId = payments.orderIdForRequest?.(amount, req.user.id, requestId);
    let intent = intentId ? db.orders.find(order => order.id === intentId) : undefined;
    if (intent && (intent.userId !== req.user.id || intent.amount !== amount || intent.provider !== payments.name)) {
      return res.status(409).json({ error: 'Order conflict.' });
    }
    if (intent?.checkoutUrl) return res.json({ ...intent, simulated: payments.simulated });
    if (intentId && !intent) {
      intent = { id: intentId, provider: payments.name, userId: req.user.id, amount, method, status: 'created', createdAt: now() };
      db.orders.push(intent);
      store.save();
    }
    let created: Awaited<ReturnType<PaymentProvider['createOrder']>>;
    try {
      let pending = intentId ? pendingOrders.get(intentId) : undefined;
      if (!pending) {
        pending = payments.createOrder(amount, req.user.id, requestId);
        if (intentId) pendingOrders.set(intentId, pending);
      }
      created = await pending;
    } catch {
      return res.status(503).json({ error: 'Payment provider could not create a sandbox order. Try again with the same request.' });
    } finally {
      if (intentId) pendingOrders.delete(intentId);
    }
    const { providerOrderId, checkoutUrl } = created;
    if (intent) {
      if (providerOrderId !== intent.id || !checkoutUrl || !db.orders.includes(intent)) {
        return res.status(409).json({ error: 'Order conflict.' });
      }
      intent.checkoutUrl = checkoutUrl;
      store.save();
      return res.status(201).json({ ...intent, simulated: payments.simulated });
    }
    const existing = db.orders.find(x => x.id === providerOrderId);
    if (existing) {
      if (existing.userId !== req.user.id || existing.amount !== amount || existing.provider !== payments.name) return res.status(409).json({ error: 'Order conflict.' });
      return res.json({ ...existing, simulated: payments.simulated });
    }
    const o = { id: providerOrderId, provider: payments.name, checkoutUrl, userId: req.user.id, amount, method, status: 'created' as const, createdAt: now() };
    db.orders.push(o);
    store.save();
    res.status(201).json({ ...o, simulated: payments.simulated });
  }));
  app.get('/payments/orders/:id', wrap(async (req, res) => {
    const o = db.orders.find((x) => x.id === req.params.id && x.userId === req.user.id);
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (o.status === 'created' && o.provider === payments.name && payments.reconcile) {
      try { const e = await payments.reconcile(o.id, o.amount); if (e) applyPayment(e); }
      catch { return res.status(503).json({ error: 'Could not verify the sandbox payment yet. No credits were added by this request.' }); }
    }
    return res.json({ ...o, simulated: true }); // every supported payment mode is non-cash
  }));
  // Stand-in for the payment page while payments are mocked. Goes through the same signed-event path.
  app.post('/payments/orders/:id/simulate', wrap((req, res) => {
    if (!(payments instanceof MockPayments)) return res.status(404).json({ error: 'Not available' });
    const o = db.orders.find((x) => x.id === req.params.id && x.userId === req.user.id);
    if (!o || (o.provider ?? 'mock') !== 'mock') return res.status(404).json({ error: 'Not found' });
    const ev = payments.event({ orderId: o.id, paymentId: 'pay_mock_' + id().slice(0, 10), amount: o.amount, status: req.body?.outcome === 'fail' ? 'failed' : 'captured' });
    if (payments.verify(ev.raw, ev.signature)) applyPayment(JSON.parse(ev.raw));
    res.json({ order: o, balance: engine.balance(req.user.id) });
  }));

  // ---- versioned draft acknowledgement (not binding terms) ----
  app.get('/policies/acknowledgements', wrap((req, res) => res.json({ records: listPolicyAcknowledgements(db.policyAcknowledgements ?? [], req.user.id) })));
  app.post('/policies/acknowledgements', wrap((req, res) => {
    try {
      const recorded = recordPolicyAcknowledgement(db.policyAcknowledgements ??= [], req.user.id, req.body);
      store.save();
      res.status(recorded.created ? 201 : 200).json(recorded);
    } catch (e) {
      if (e instanceof PolicyAcknowledgementError) return res.status(e.status).json({ error: e.message, code: e.code });
      throw e;
    }
  }));

  // ---- privacy & data rights (DPDP Act 2023) ------------------------------
  app.get('/privacy/consents', wrap((req, res) => {
    const lang: Lang = req.query.lang === 'hi' ? 'hi' : 'en';
    res.json({
      noticeVersion: NOTICE_VERSION,
      current: purposes(lang).map((p) => ({ ...p, granted: latestConsent(req.user.id, p.id)?.granted ?? false, at: latestConsent(req.user.id, p.id)?.at ?? null })),
      history: db.consents.filter((c) => c.userId === req.user.id)
    });
  }));
  app.post('/privacy/consents', wrap((req, res) => {
    const purpose = String(req.body?.purpose) as ConsentPurpose;
    const granted = req.body?.granted === true;
    if (!PURPOSES.some((p) => p.id === purpose)) return res.status(400).json({ error: 'Unknown purpose.' });
    if (purpose === 'service' && !granted) return res.status(400).json({ error: 'Withdrawing this consent closes your account. Use Delete account instead.', code: 'use_delete' });
    db.consents.unshift({ id: id(), userId: req.user.id, purpose, granted, noticeVersion: NOTICE_VERSION, at: now(), via: 'settings' });
    store.save();
    res.json({ ok: true });
  }));
  app.post('/privacy/nominee', wrap((req, res) => {
    const { name, email: em, relation } = req.body || {};
    if (!name || !EMAIL_RE.test(String(em || ''))) return res.status(400).json({ error: 'Name and a valid email of the nominee are required.' });
    req.user.nominee = { name: String(name).slice(0, 80), email: String(em).slice(0, 120), relation: String(relation || '').slice(0, 40), at: now() };
    store.save();
    res.json(req.user.nominee);
  }));
  app.get('/privacy/grievances', wrap((req, res) => res.json(db.grievances.filter((g) => g.userId === req.user.id).reverse())));
  app.get('/privacy/export', wrap(async (req, res) => {
    const uid = req.user.id;
    const n = notice(req.user.lang === 'hi' ? 'hi' : 'en');
    let cloudDriveFiles;
    try {
      cloudDriveFiles = await storage.walk(uid);
    } catch {
      return res.status(503).json({ error: 'Cloud Drive could not be listed. Retry the export later.', code: 'storage_unavailable' });
    }
    res.setHeader('content-disposition', 'attachment; filename="cura-my-data.json"');
    res.json({
      exportedAt: now(),
      summary: { whatWeHold: n.dataWeCollect, whyWeUseIt: n.purposes, whoProcessesIt: n.processors, whereItIsStored: n.whereStored, howLongWeKeepIt: n.retention },
      user: req.user, settings: db.settings[uid],
      consents: db.consents.filter((c) => c.userId === uid), policyAcknowledgements: listPolicyAcknowledgements(db.policyAcknowledgements ?? [], uid), walletBalance: engine.balance(uid),
      transactions: db.txns.filter((t) => t.userId === uid), payments: db.orders.filter((o) => o.userId === uid),
      projects: db.projects.filter((p) => p.userId === uid), sessions: db.sessions.filter((s) => s.userId === uid),
      renders: db.renders.filter((r) => r.userId === uid), complaints: db.grievances.filter((g) => g.userId === uid),
      notifications: db.notices.filter((x) => x.userId === uid), cloudDriveFiles
    });
  }));
  app.delete('/me', wrap(async (req, res) => {
    if (String(req.body?.confirm || '') !== req.user.email) return res.status(400).json({ error: 'Type your email to confirm.' });
    await eraseAccount(req.user.id, 'user request');
    res.json({ ok: true });
  }, true));

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof StoreUnavailable) return res.status(503).set('Cache-Control', 'no-store').json({ error: 'Local database is unavailable.', code: 'storage_unavailable' });
    if (err instanceof LaunchError) return res.status(409).json({ error: err.message, code: err.code });
    if (err.message === 'bad path' || err.message === 'bad user') return res.status(400).json({ error: 'Invalid path.' });
    if ((err as Error & { type?: string }).type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if ((err as Error & { type?: string }).type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body.' });
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return res.status(404).json({ error: 'Not found' });
    // Avoid logging provider response bodies, tokens or personal data.
    console.error('[reanderly] Request failed', err.name);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  return { app, engine, payments, eraseAccount };
}
