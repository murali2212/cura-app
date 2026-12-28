import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { sweepInactive } from './erase.ts';
import { OutboxEmail } from './providers/email.ts';
import { makeGpuProvider } from './providers/gpu.ts';
import { makeGoogleAuthFromEnv } from './providers/google-auth.ts';
import { CashfreeSandboxPayments } from './providers/cashfree.ts';
import { DisabledPayments, MockPayments, type PaymentProvider } from './providers/payments.ts';
import { LocalDiskStorage, makeS3Storage, type StorageProvider } from './providers/storage.ts';
import { Store } from './store.ts';

// npm workspace scripts execute within services/api, so load the repo-root .env explicitly.
const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const mode = process.env.APP_MODE || 'demo';
if (!['demo', 'pilot'].includes(mode)) throw new Error('APP_MODE must be demo or pilot. Public production operation is not enabled.');
const authMode = process.env.AUTH_MODE || (mode === 'pilot' ? 'google' : 'demo');
if (authMode !== 'google' && authMode !== 'demo') throw new Error('Unknown AUTH_MODE');
if (mode === 'pilot' && authMode !== 'google') throw new Error('Pilot requires real Google authentication mode.');
const googleAuth = makeGoogleAuthFromEnv();
if (mode === 'pilot' && !googleAuth) throw new Error('Pilot requires configured Google OAuth credentials.');
const dataDir = fileURLToPath(new URL(mode === 'pilot' ? '../data/pilot/' : '../data/', import.meta.url));
const port = Number(process.env.API_PORT || 8787);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API_PORT');
const simSpeed = Number(process.env.SIM_SPEED || 1);
if (!Number.isFinite(simSpeed) || simSpeed < 1 || (mode === 'pilot' && simSpeed !== 1)) throw new Error('Invalid SIM_SPEED. Pilot uses real time.');

let storage: StorageProvider;
const storageKind = process.env.STORAGE || 'local';
if (storageKind === 's3') {
  if (!process.env.S3_BUCKET) throw new Error('STORAGE=s3 needs S3_BUCKET in .env');
  storage = await makeS3Storage(process.env.S3_BUCKET, process.env.AWS_REGION || 'ap-south-1');
} else if (storageKind === 'local') {
  storage = new LocalDiskStorage(dataDir + 'drive');
} else throw new Error('Unknown STORAGE. Choose local or s3.');

const paymentKind = process.env.PAYMENT_PROVIDER || (mode === 'pilot' ? 'disabled' : 'mock');
let payments: PaymentProvider;
if (paymentKind === 'cashfree_sandbox') {
  payments = new CashfreeSandboxPayments({
    clientId: process.env.CASHFREE_SANDBOX_CLIENT_ID || '',
    clientSecret: process.env.CASHFREE_SANDBOX_CLIENT_SECRET || '',
    testPhone: process.env.CASHFREE_SANDBOX_TEST_PHONE || ''
  });
} else if (paymentKind === 'mock' && mode === 'demo') payments = new MockPayments();
else if (paymentKind === 'disabled') payments = new DisabledPayments();
else throw new Error('Supported payment modes: disabled, cashfree_sandbox, or mock in local demo mode only. Live payments are blocked.');

const gpu = makeGpuProvider();
if (mode === 'demo' && gpu.simulated === false) throw new Error('IBEE preflight belongs in isolated pilot mode.');
const email = new OutboxEmail(dataDir + 'outbox.log');
const store = new Store(dataDir + 'db.json');
const { app, engine, eraseAccount } = createApp({ store, gpu, storage, email, payments, authMode, googleAuth, devCodes: mode === 'demo' && authMode === 'demo' });

const server = app.listen(port, '127.0.0.1', () => {
  console.log(`[reanderly] API http://127.0.0.1:${port} mode=${mode} storage=${storage.name} gpu=${gpu.name} payments=${payments.name} auth=${authMode} email=outbox`);

  // Prevent overlapping async billing and cleanup ticks.
  let ticking = false;
  setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try { store.assertAvailable(); await engine.advance(1); }
    catch { console.error('[reanderly] session reconciliation tick failed'); }
    finally { ticking = false; }
  }, 60000 / simSpeed);

  if (mode === 'demo') {
    const sweep = () => {
      if (ticking) return;
      try { store.assertAvailable(); }
      catch { return; }
      void sweepInactive(store, engine, storage, email, new Date(), eraseAccount).catch(() => console.error('[reanderly] inactivity sweep failed'));
    };
    sweep();
    setInterval(sweep, 6 * 3600 * 1000);
  }
});
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(`[reanderly] API could not bind to 127.0.0.1:${port} (${error.code || error.name})`);
  store.close();
  process.exitCode = 1;
});
