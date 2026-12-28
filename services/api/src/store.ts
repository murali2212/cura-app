import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import type { App, Db } from './types.ts';

export const APPS: App[] = [
  { id: 'blender', name: 'Blender', version: '4.2 LTS', versions: ['4.2 LTS', '4.1'], ratePerHour: 6000, status: 'available', art: 'radial-gradient(circle at 70% 30%,#D9D9D9,#3A3A3A 70%)' },
  { id: 'resolve', name: 'DaVinci Resolve', version: '19', versions: ['19', '18.6'], ratePerHour: 7500, status: 'available', art: 'linear-gradient(140deg,#B3121B,#2A0406 60%,#0D0203)' },
  { id: 'unreal', name: 'Unreal Engine', version: '5.4', versions: [], ratePerHour: null, status: 'coming_soon', art: 'linear-gradient(180deg,#3A3A3A,#121212)' },
  { id: 'maya', name: 'Maya', version: '', versions: [], ratePerHour: null, status: 'planned', art: '#1C1C1C' },
  { id: 'houdini', name: 'Houdini', version: '', versions: [], ratePerHour: null, status: 'planned', art: '#1C1C1C' },
  { id: 'c4d', name: 'Cinema 4D', version: '', versions: [], ratePerHour: null, status: 'planned', art: '#1C1C1C' }
];

export const id = () => randomUUID();
export const token = () => randomBytes(24).toString('hex');
export const now = () => new Date().toISOString();

export function emptyDb(): Db {
  return { users: [], tokens: {}, tokenExpiresAt: {}, policyAcknowledgements: [], consents: [], wallets: {}, txns: [], projects: [], sessions: [], renders: [], grievances: [], settings: {}, erasureLog: [], notices: [], orders: [], processedPayments: [], otps: [], breaches: [] };
}

export class StoreUnavailable extends Error {}

function parseDb(raw: string): Db {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.users) || !Array.isArray(parsed.sessions) || typeof parsed.tokens !== 'object' || !parsed.tokens) {
    throw new Error('Invalid database');
  }
  return { ...emptyDb(), ...parsed };
}

/** Local demo and pilot state. The application state is committed as one versioned snapshot. */
export class Store {
  readonly db: Db;
  private connection?: DatabaseSync;
  private revision = 0;
  private persisted?: string;
  private failed = false;

  constructor(legacyFile: string | null) {
    if (!legacyFile) {
      this.db = emptyDb();
      return;
    }
    mkdirSync(dirname(legacyFile), { recursive: true, mode: 0o700 });
    const connection = new DatabaseSync(legacyFile + '.sqlite');
    try {
      connection.exec('PRAGMA busy_timeout = 5000; PRAGMA synchronous = FULL; BEGIN IMMEDIATE');
      const version = connection.prepare('PRAGMA user_version').get()?.user_version;
      if (version === 0) {
        const initial = existsSync(legacyFile) ? parseDb(readFileSync(legacyFile, 'utf8')) : emptyDb();
        connection.exec(`
          CREATE TABLE snapshot (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            revision INTEGER NOT NULL CHECK (revision >= 0),
            body TEXT NOT NULL CHECK (json_valid(body))
          ) STRICT;
          PRAGMA user_version = 1;
        `);
        for (const [key, userId] of Object.entries(initial.tokens)) {
          if (!/^[a-f0-9]{48}$/.test(key)) continue;
          const hash = createHash('sha256').update(key).digest('hex');
          initial.tokens[hash] = userId;
          delete initial.tokens[key];
          if (initial.tokenExpiresAt && Object.hasOwn(initial.tokenExpiresAt, key)) {
            initial.tokenExpiresAt[hash] = initial.tokenExpiresAt[key];
            delete initial.tokenExpiresAt[key];
          }
        }
        connection.prepare('INSERT INTO snapshot (id, revision, body) VALUES (1, 0, ?)').run(JSON.stringify(initial));
      } else if (version !== 1) {
        throw new Error('Unsupported local database schema');
      }
      const row = connection.prepare('SELECT revision, body FROM snapshot WHERE id = 1').get();
      if (typeof row?.revision !== 'number' || typeof row.body !== 'string') throw new Error('Missing database snapshot');
      this.revision = row.revision;
      this.db = parseDb(row.body);
      this.persisted = JSON.stringify(this.db);
      connection.exec('COMMIT');
      this.connection = connection;
    } catch {
      connection.close();
      throw new StoreUnavailable('Local database could not be opened. Preserve the database and legacy JSON before recovery.');
    }
  }

  assertAvailable() {
    if (!this.failed && this.connection) {
      try {
        const row = this.connection.prepare('SELECT revision FROM snapshot WHERE id = 1').get();
        this.failed = row?.revision !== this.revision;
      } catch {
        this.failed = true;
      }
    }
    if (this.failed) throw new StoreUnavailable('Local database requires recovery or an API restart.');
  }

  save() {
    this.assertAvailable();
    if (!this.connection) return;
    try {
      const body = JSON.stringify(this.db);
      if (body === this.persisted) return;
      const result = this.connection.prepare('UPDATE snapshot SET revision = revision + 1, body = ? WHERE id = 1 AND revision = ?')
        .run(body, this.revision);
      if (result.changes !== 1) throw new Error('Database changed since startup');
      this.revision++;
      this.persisted = body;
    } catch {
      this.failed = true;
      throw new StoreUnavailable('Local database write failed. Restart or restore a verified backup.');
    }
  }

  backup(destination: string) {
    this.assertAvailable();
    if (!this.connection || existsSync(destination)) throw new Error('A new backup path and an on-disk database are required.');
    this.connection.prepare('VACUUM INTO ?').run(destination);
  }

  close() {
    this.connection?.close();
    this.failed = true;
  }
}
