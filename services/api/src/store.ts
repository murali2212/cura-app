import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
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

/** Single-process local demo/pilot store. Not a hosted multi-worker production database. */
export class Store {
  db: Db;
  constructor(private file: string | null) {
    this.db = emptyDb();
    if (file && existsSync(file)) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.users) || !Array.isArray(parsed.sessions) || typeof parsed.tokens !== 'object' || !parsed.tokens) throw new Error('Invalid database');
        this.db = { ...emptyDb(), ...parsed };
      } catch { throw new Error('Local database could not be read. Recover the original file before restarting; no data was overwritten.'); }
    }
  }
  save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.db, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
}
