import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Engine, LaunchError, MIN_LAUNCH_MINUTES } from './engine.ts';
import { MIN_AGE, NOTICE_VERSION, PURPOSES, ageOn, hash, notice, pseudonym } from './privacy.ts';
import type { GpuProvider } from './providers/gpu.ts';
import { cleanPath, type StorageProvider } from './providers/storage.ts';
import { APPS, Store, id, now, token } from './store.ts';
import type { ConsentPurpose, Project, User } from './types.ts';

const DEFAULT_SETTINGS = {
  intro: true, sound: true, boot: true, minToTray: true, overlay: false,
  idleStop: true, warnLowCredit: true, monthlyLimit: 300000,
  resolution: '2560 × 1440', fps: '60 fps', quality: 'Auto', region: 'Mumbai',
  driveLetter: 'D:', connectDrive: true, offlineCopies: false,
  nRender: true, nAutoStop: true, nLowCredit: true
};

type Authed = Request & { user: User };
const wrap = (fn: (req: Authed, res: Response) => Promise<unknown> | unknown) =>
  (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req as Authed, res)).catch(next);

const latestConsent = (store: Store, userId: string, purpose: ConsentPurpose) =>
  store.db.consents.find((c) => c.userId === userId && c.purpose === purpose);

export function createApp(opts: { store: Store; gpu: GpuProvider; storage: StorageProvider; simulatedPayments?: boolean }) {
  const { store, gpu, storage } = opts;
  const engine = new Engine(store, gpu);
  const db = store.db;
  const app = express();
  app.use(cors({ origin: [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, 'null'] }));
  app.use(express.json({ limit: '1mb' }));

  // ---- public ---------------------------------------------------------
  app.get('/health', (_q, res) => res.json({ ok: true, gpu: gpu.name, storage: storage.name }));
  app.get('/privacy/notice', (_q, res) => res.json(notice()));
  app.get('/apps', (_q, res) => res.json(APPS));

  app.post('/auth/signup', wrap((req, res) => {
    const { name, email, dob, consents } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 80);
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanName) return res.status(400).json({ error: 'Please enter your name.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return res.status(400).json({ error: 'Please enter a valid email.' });
    const age = ageOn(String(dob || ''));
    if (age === null) return res.status(400).json({ error: 'Please enter your date of birth.' });
    // DPDP s.9: no verifiable parental consent flow, so under-18s cannot sign up.
    if (age < MIN_AGE) return res.status(403).json({ error: `Cura is only for people aged ${MIN_AGE} or older.`, code: 'underage' });
    const given = (consents || {}) as Record<string, boolean>;
    if (given.service !== true) return res.status(400).json({ error: 'You need to agree to the privacy notice to create an account.', code: 'consent_required' });
    if (db.users.some((u) => u.email === cleanEmail)) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    const user: User = { id: id(), name: cleanName, email: cleanEmail, adultDeclaredAt: now(), createdAt: now() };
    db.users.push(user);
    db.wallets[user.id] = 0;
    db.settings[user.id] = { ...DEFAULT_SETTINGS };
    for (const p of PURPOSES) db.consents.unshift({ id: id(), userId: user.id, purpose: p.id, granted: given[p.id] === true, noticeVersion: NOTICE_VERSION, at: now(), via: 'signup' });
    const t = token();
    db.tokens[t] = user.id;
    store.save();
    res.status(201).json({ token: t, user });
  }));

  // Local mock sign-in by email. Replace with real auth (OTP / Supabase) before launch.
  app.post('/auth/login', wrap((req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === email);
    if (!user) return res.status(404).json({ error: 'No account with this email.' });
    const t = token();
    db.tokens[t] = user.id;
    store.save();
    res.json({ token: t, user });
  }));

  app.post('/grievances', wrap((req, res) => {
    const { email, subject, body } = req.body || {};
    if (!email || !subject || !body) return res.status(400).json({ error: 'Email, subject and details are required.' });
    const g = { id: id(), userId: null, email: String(email).slice(0, 200), subject: String(subject).slice(0, 200), body: String(body).slice(0, 5000), at: now(), status: 'open' as const };
    const auth = req.header('authorization')?.replace(/^Bearer /, '');
    if (auth && db.tokens[auth]) (g as { userId: string | null }).userId = db.tokens[auth];
    db.grievances.push(g);
    store.save();
    res.status(201).json({ id: g.id, message: 'Received. The Grievance Officer will reply within 30 days.' });
  }));

  // ---- signed in --------------------------------------------------------
  app.use((req, res, next) => {
    const t = req.header('authorization')?.replace(/^Bearer /, '') || '';
    const uid = db.tokens[t];
    const user = uid && db.users.find((u) => u.id === uid);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    (req as Authed).user = user;
    next();
  });

  app.post('/auth/logout', wrap((req, res) => {
    const t = req.header('authorization')!.replace(/^Bearer /, '');
    delete db.tokens[t];
    store.save();
    res.json({ ok: true });
  }));

  app.get('/me', wrap((req, res) => res.json({ user: req.user, balance: engine.balance(req.user.id), settings: db.settings[req.user.id] })));

  app.patch('/me', wrap((req, res) => {
    const { name, email } = req.body || {};
    if (name !== undefined) req.user.name = String(name).trim().slice(0, 80) || req.user.name;
    if (email !== undefined) {
      const e = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({ error: 'Please enter a valid email.' });
      if (db.users.some((u) => u.email === e && u.id !== req.user.id)) return res.status(409).json({ error: 'That email is used by another account.' });
      req.user.email = e;
    }
    store.save();
    res.json({ user: req.user });
  }));

  app.patch('/settings', wrap((req, res) => {
    const s = db.settings[req.user.id];
    for (const [k, v] of Object.entries(req.body || {})) if (k in DEFAULT_SETTINGS && typeof v === typeof (DEFAULT_SETTINGS as Record<string, unknown>)[k]) s[k] = v as never;
    store.save();
    res.json(s);
  }));

  // Status poll: everything the shell needs every few seconds.
  app.get('/status', wrap((req, res) => {
    const s = engine.running(req.user.id);
    const bal = engine.balance(req.user.id);
    const rate = s?.ratePerHour ?? APPS[0].ratePerHour!;
    res.json({
      balance: bal,
      minutesLeft: Math.floor(bal / (rate / 60)),
      lowCredit: bal < (rate * MIN_LAUNCH_MINUTES) / 60,
      session: s ? { ...s, app: APPS.find((a) => a.id === s.appId)?.name, project: db.projects.find((p) => p.id === s.projectId)?.name ?? null } : null,
      lastStopped: db.sessions.find((x) => x.userId === req.user.id && x.state === 'stopped') ?? null,
      rendering: db.renders.filter((r) => r.userId === req.user.id && (r.state === 'rendering' || r.state === 'queued')).length
    });
  }));

  // ---- projects ---------------------------------------------------------
  const mine = (req: Authed) => db.projects.filter((p) => p.userId === req.user.id).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const proj = (req: Authed) => db.projects.find((p) => p.id === req.params.id && p.userId === req.user.id);

  app.get('/projects', wrap((req, res) => res.json(mine(req))));
  app.post('/projects', wrap(async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    const appId = String(req.body?.appId || 'blender');
    if (!name) return res.status(400).json({ error: 'Give the project a name.' });
    if (!APPS.some((a) => a.id === appId && a.status === 'available')) return res.status(400).json({ error: 'Pick Blender or DaVinci Resolve.' });
    if (mine(req).some((p) => p.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'You already have a project with this name.' });
    const p: Project = { id: id(), userId: req.user.id, name, appId, description: String(req.body?.description || '').slice(0, 400), cover: null, showTitleOnCover: true, openedAt: now(), sizeBytes: 0, files: 0, minutesUsed: 0, spent: 0, monthlyLimit: 300000, versions: [] };
    db.projects.push(p);
    await storage.mkdir(req.user.id, 'Projects/' + name.replace(/[\\/:*?"<>|]/g, '_'));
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
    const v = { id: 'v' + (p.versions.length + 1), note: String(req.body?.note || 'Saved version').slice(0, 120), at: now(), sizeBytes: p.sizeBytes };
    p.versions.unshift(v);
    store.save();
    res.status(201).json(v);
  }));

  // ---- sessions ---------------------------------------------------------
  app.post('/sessions', wrap(async (req, res) => {
    try {
      const s = await engine.launch(req.user.id, String(req.body?.appId), req.body?.projectId ?? null);
      res.status(201).json(s);
    } catch (e) {
      if (e instanceof LaunchError) return res.status(409).json({ error: e.message, code: e.code });
      throw e;
    }
  }));
  app.post('/sessions/:id/stop', wrap(async (req, res) => {
    const s = db.sessions.find((x) => x.id === req.params.id && x.userId === req.user.id);
    if (!s) return res.status(404).json({ error: 'Not found' });
    await engine.stop(s);
    res.json(s);
  }));
  app.get('/sessions', wrap((req, res) => res.json(db.sessions.filter((s) => s.userId === req.user.id).slice(0, 50))));

  // ---- renders ----------------------------------------------------------
  app.get('/renders', wrap((req, res) => res.json(db.renders.filter((r) => r.userId === req.user.id).map((r) => ({ ...r, project: db.projects.find((p) => p.id === r.projectId)?.name ?? '—' })))));
  app.post('/renders', wrap((req, res) => {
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
  app.put('/drive/file', express.raw({ type: '*/*', limit: '200mb' }), wrap(async (req, res) => {
    const path = cleanPath(String(req.query.path || ''));
    if (!path) return res.status(400).json({ error: 'File name needed.' });
    await storage.put(req.user.id, path, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    const p = db.projects.find((x) => x.userId === req.user.id && path.startsWith('Projects/' + x.name + '/'));
    if (p) { p.files += 1; p.sizeBytes += Buffer.isBuffer(req.body) ? req.body.length : 0; store.save(); }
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

  // ---- wallet -------------------------------------------------------------
  app.get('/wallet', wrap((req, res) => res.json({ balance: engine.balance(req.user.id), txns: db.txns.filter((t) => t.userId === req.user.id).slice(0, 200) })));
  app.post('/wallet/topup', wrap((req, res) => {
    const amount = Number(req.body?.amount) | 0;
    if (![20000, 50000, 100000, 200000].includes(amount)) return res.status(400).json({ error: 'Pick ₹200, ₹500, ₹1,000 or ₹2,000.' });
    if (!opts.simulatedPayments) return res.status(501).json({ error: 'Payments are not connected yet.' });
    engine.addTxn(req.user.id, `Test credits added · ${String(req.body?.method || 'UPI')}`, amount, true);
    store.save();
    res.json({ balance: engine.balance(req.user.id), simulated: true });
  }));

  // ---- privacy & data rights (DPDP Act 2023) ------------------------------
  app.get('/privacy/consents', wrap((req, res) => res.json({
    noticeVersion: NOTICE_VERSION,
    current: PURPOSES.map((p) => ({ ...p, granted: latestConsent(store, req.user.id, p.id)?.granted ?? false, at: latestConsent(store, req.user.id, p.id)?.at ?? null })),
    history: db.consents.filter((c) => c.userId === req.user.id)
  })));
  app.post('/privacy/consents', wrap(async (req, res) => {
    const purpose = String(req.body?.purpose) as ConsentPurpose;
    const granted = req.body?.granted === true;
    if (!PURPOSES.some((p) => p.id === purpose)) return res.status(400).json({ error: 'Unknown purpose.' });
    if (purpose === 'service' && !granted) return res.status(400).json({ error: 'Withdrawing this consent closes your account. Use Delete account instead.', code: 'use_delete' });
    db.consents.unshift({ id: id(), userId: req.user.id, purpose, granted, noticeVersion: NOTICE_VERSION, at: now(), via: 'settings' });
    store.save();
    res.json({ ok: true });
  }));
  app.post('/privacy/nominee', wrap((req, res) => {
    const { name, email, relation } = req.body || {};
    if (!name || !email) return res.status(400).json({ error: 'Name and email of the nominee are required.' });
    req.user.nominee = { name: String(name).slice(0, 80), email: String(email).slice(0, 120), relation: String(relation || '').slice(0, 40), at: now() };
    store.save();
    res.json(req.user.nominee);
  }));
  app.get('/privacy/export', wrap(async (req, res) => {
    const uid = req.user.id;
    const drive = await storage.list(uid, '').catch(() => []);
    res.setHeader('content-disposition', 'attachment; filename="cura-my-data.json"');
    res.json({
      exportedAt: now(), noticeVersion: NOTICE_VERSION, user: req.user, settings: db.settings[uid],
      consents: db.consents.filter((c) => c.userId === uid), walletBalance: engine.balance(uid),
      transactions: db.txns.filter((t) => t.userId === uid), projects: db.projects.filter((p) => p.userId === uid),
      sessions: db.sessions.filter((s) => s.userId === uid), renders: db.renders.filter((r) => r.userId === uid),
      grievances: db.grievances.filter((g) => g.userId === uid), cloudDriveTopLevel: drive
    });
  }));
  app.delete('/me', wrap(async (req, res) => {
    if (String(req.body?.confirm || '') !== req.user.email) return res.status(400).json({ error: 'Type your email to confirm.' });
    const uid = req.user.id;
    const s = engine.running(uid);
    if (s) await engine.stop(s, 'Account deleted');
    await storage.removeAll(uid);
    const alias = pseudonym(uid);
    // Keep tax records and consent proof, but with the person removed.
    for (const t of db.txns) if (t.userId === uid) t.userId = alias;
    for (const c of db.consents) if (c.userId === uid) c.userId = alias;
    for (const g of db.grievances) if (g.userId === uid) { g.userId = alias; g.email = '[erased]'; }
    db.projects = db.projects.filter((p) => p.userId !== uid);
    db.sessions = db.sessions.filter((x) => x.userId !== uid);
    db.renders = db.renders.filter((r) => r.userId !== uid);
    delete db.wallets[uid];
    delete db.settings[uid];
    for (const [t, u] of Object.entries(db.tokens)) if (u === uid) delete db.tokens[t];
    db.users = db.users.filter((u) => u.id !== uid);
    db.erasureLog.push({ userIdHash: hash(uid), at: now() });
    store.save();
    res.json({ ok: true });
  }));

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err.message === 'bad path' || err.message === 'bad user') return res.status(400).json({ error: 'Invalid path.' });
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return res.status(404).json({ error: 'Not found' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  return { app, engine };
}
