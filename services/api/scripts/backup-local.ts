import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.ts';

const [mode, destination] = process.argv.slice(2);
if (!['demo', 'pilot'].includes(mode) || !destination) {
  throw new Error('Usage: npm run backup:local -w services/api -- <demo|pilot> <new-absolute-backup-file>');
}
const legacy = fileURLToPath(new URL(mode === 'pilot' ? '../data/pilot/db.json' : '../data/db.json', import.meta.url));
if (!existsSync(legacy + '.sqlite')) throw new Error('No SQLite database exists for the selected mode.');
const store = new Store(legacy);
try {
  store.backup(resolve(destination));
  console.log('Local metadata backup completed. Store it with restricted access.');
} finally {
  store.close();
}
