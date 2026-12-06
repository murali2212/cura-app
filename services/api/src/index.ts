import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { sweepInactive } from './erase.ts';
import { OutboxEmail } from './providers/email.ts';
import { makeGpuProvider } from './providers/gpu.ts';
import { MockPayments } from './providers/payments.ts';
import { LocalDiskStorage, makeS3Storage, type StorageProvider } from './providers/storage.ts';
import { Store } from './store.ts';

const dataDir = fileURLToPath(new URL('../data/', import.meta.url));
const port = Number(process.env.API_PORT || 8787);
const simSpeed = Math.max(1, Number(process.env.SIM_SPEED || 1));

let storage: StorageProvider;
if (process.env.STORAGE === 's3') {
  if (!process.env.S3_BUCKET) throw new Error('STORAGE=s3 needs S3_BUCKET in .env');
  storage = await makeS3Storage(process.env.S3_BUCKET, process.env.AWS_REGION || 'ap-south-1');
} else {
  storage = new LocalDiskStorage(dataDir + 'drive');
}

// Email goes to data/outbox.log until a real sender (e.g. Amazon SES) is connected.
const email = new OutboxEmail(dataDir + 'outbox.log');
const store = new Store(dataDir + 'db.json');
const { app, engine } = createApp({ store, gpu: makeGpuProvider(), storage, email, payments: new MockPayments(), devCodes: true });

// One simulated minute every 60/SIM_SPEED seconds.
setInterval(() => { engine.advance(1).catch((e) => console.error('[cura] tick failed', e)); }, 60000 / simSpeed);

// Inactive accounts: warn 48 h before 3 years of no use, then erase. Checked every 6 hours.
const sweep = () => sweepInactive(store, engine, storage, email).catch((e) => console.error('[cura] inactivity sweep failed', e));
sweep();
setInterval(sweep, 6 * 3600 * 1000);

app.listen(port, '127.0.0.1', () => {
  console.log(`[cura] API on http://127.0.0.1:${port}  storage=${storage.name}  gpu=mock  payments=simulated  email=outbox  sim-speed=${simSpeed}x`);
});
