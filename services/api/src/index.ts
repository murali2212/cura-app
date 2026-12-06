import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { makeGpuProvider } from './providers/gpu.ts';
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

const store = new Store(dataDir + 'db.json');
const { app, engine } = createApp({ store, gpu: makeGpuProvider(), storage, simulatedPayments: true });

// One simulated minute every 60/SIM_SPEED seconds.
setInterval(() => { engine.advance(1).catch((e) => console.error('[cura] tick failed', e)); }, 60000 / simSpeed);

app.listen(port, '127.0.0.1', () => {
  console.log(`[cura] API on http://127.0.0.1:${port}  storage=${storage.name}  gpu=mock  sim-speed=${simSpeed}x`);
});
