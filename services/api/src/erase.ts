import type { Engine } from './engine.ts';
import { INACTIVE_DAYS } from './engine.ts';
import { hash, pseudonym } from './privacy.ts';
import type { EmailProvider } from './providers/email.ts';
import type { StorageProvider } from './providers/storage.ts';
import { now, type Store } from './store.ts';

/**
 * Erase one person (DPDP s.8(7) / s.12). Files, projects, sessions, renders,
 * settings, notices, sign-in tokens and codes go. Tax records and consent proof
 * stay, with the person replaced by a pseudonym.
 */
export async function eraseUser(store: Store, engine: Engine, storage: StorageProvider, uid: string, reason: string) {
  const db = store.db;
  const s = engine.running(uid);
  if (s) await engine.stop(s, 'Account deleted');
  // Keep the account and recovery records if provider cleanup is unresolved.
  if (engine.running(uid)) throw new Error('Session cleanup pending');
  await storage.removeAll(uid);
  const alias = pseudonym(uid);
  const email = db.users.find((u) => u.id === uid)?.email;
  for (const t of db.txns) if (t.userId === uid) t.userId = alias;
  for (const c of db.consents) if (c.userId === uid) c.userId = alias;
  for (const a of db.policyAcknowledgements ?? []) if (a.userId === uid) a.userId = alias;
  for (const o of db.orders) if (o.userId === uid) o.userId = alias;
  for (const g of db.grievances) if (g.userId === uid || (email && g.email === email)) { g.userId = alias; g.email = '[erased]'; }
  db.projects = db.projects.filter((p) => p.userId !== uid);
  db.sessions = db.sessions.filter((x) => x.userId !== uid);
  db.renders = db.renders.filter((r) => r.userId !== uid);
  db.notices = db.notices.filter((n) => n.userId !== uid);
  if (email) db.otps = db.otps.filter((o) => o.email !== email && o.userId !== uid);
  delete db.wallets[uid];
  delete db.settings[uid];
  for (const [t, u] of Object.entries(db.tokens)) if (u === uid) { delete db.tokens[t]; if (db.tokenExpiresAt) delete db.tokenExpiresAt[t]; }
  db.users = db.users.filter((u) => u.id !== uid);
  db.erasureLog.push({ userIdHash: hash(uid), at: now(), reason });
  store.save();
}

/** Purpose ends when an account is unused for 3 years: warn 48 h before, then erase (DPDP s.8(7)). */
export async function sweepInactive(
  store: Store, engine: Engine, storage: StorageProvider, email: EmailProvider, at = new Date(),
  erase = (userId: string, reason: string) => eraseUser(store, engine, storage, userId, reason)
) {
  const limit = INACTIVE_DAYS * 86400000;
  const warnAt = limit - 48 * 3600000;
  let warned = 0, erased = 0;
  for (const u of [...store.db.users]) {
    const idle = at.getTime() - new Date(u.lastActiveAt || u.createdAt).getTime();
    if (idle >= limit && u.inactivityWarnedAt && at.getTime() - new Date(u.inactivityWarnedAt).getTime() >= 48 * 3600000) { await erase(u.id, 'inactive 3 years'); erased++; }
    else if (idle >= warnAt && !u.inactivityWarnedAt) {
      u.inactivityWarnedAt = at.toISOString();
      email.send(u.email, 'Your Cura account will be deleted in 48 hours', 'You have not used Cura for almost 3 years. Sign in within 48 hours to keep your account, files and credit. Otherwise we delete them, as our privacy notice says.');
      engine.notify(u.id, 'inactivity', 'Account scheduled for deletion', 'You have not used Cura for almost 3 years. Use Cura within 48 hours to keep your account.');
      warned++;
    }
  }
  store.save();
  return { warned, erased };
}
