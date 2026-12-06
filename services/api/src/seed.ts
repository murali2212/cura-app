import type { StorageProvider } from './providers/storage.ts';
import { id } from './store.ts';
import type { Db, Project, Render, Session } from './types.ts';

/**
 * Sample projects so a new account looks like the design: six projects, their
 * files, versions, renders, sessions and wallet history. Everything is marked
 * sample/simulated and can be removed in Settings › Cloud Drive.
 */
const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
const MB = 1024 * 1024, GB = 1024 * MB;

const PROJECTS: { name: string; appId: string; d: string; cover: number | null; preview: string | null; opened: number; size: number; files: number; min: number; spent: number; files2: [string, string][] }[] = [
  { name: 'Ravel Apartment', appId: 'blender', d: 'A two-bedroom interior at dusk for the Ravel listing. Kitchen stills are rendering now; the walkthrough finished this morning.', cover: 0, preview: 'ravel', opened: 120, size: 2.3 * GB, files: 214, min: 1872, spent: 187200, files2: [['ravel_v12.blend', 'scene'], ['ravel_v11.blend', 'scene'], ['dusk_sky.hdr', 'hdr'], ['client_brief.pdf', 'pdf'], ['textures/oak_floor_4k.png', 'img'], ['textures/linen_sofa.png', 'img'], ['renders/kitchen_0031.exr', 'img'], ['renders/walkthrough.mp4', 'video']] },
  { name: 'Lantern Short', appId: 'resolve', d: 'A three-minute short about a lantern maker. Colour grade is half done; the sound mix is next.', cover: 1, preview: 'lantern', opened: 1500, size: 1.2 * GB, files: 86, min: 760, spent: 95000, files2: [['lantern_short.drp', 'project'], ['footage/A001_C004.mov', 'video'], ['footage/A001_C007.mov', 'video'], ['lantern_cut3.mp4', 'video'], ['music/score_v2.wav', 'audio']] },
  { name: 'Tidepool Spin', appId: 'blender', d: 'A looping product spin for a skincare brand, with water caustics and soft studio light.', cover: 2, preview: 'tidepool', opened: 300, size: 880 * MB, files: 41, min: 365, spent: 36500, files2: [['tidepool_spin.blend', 'scene'], ['tidepool_hero.png', 'img'], ['studio_soft.hdr', 'hdr']] },
  { name: 'Monsoon Title', appId: 'blender', d: 'Title sequence for a rain-themed web series. Needs a cover.', cover: null, preview: 'monsoon', opened: 4320, size: 420 * MB, files: 18, min: 130, spent: 13000, files2: [['monsoon_title.blend', 'scene'], ['rain_sim_cache.zip', 'zip']] },
  { name: 'Kiln Ceramics Ad', appId: 'resolve', d: '30-second ad for a pottery studio. Final cut approved; exports pending.', cover: 4, preview: null, opened: 10080, size: 3.1 * GB, files: 122, min: 570, spent: 71200, files2: [['kiln_ad.drp', 'project'], ['footage/wheel_closeup.mov', 'video']] },
  { name: 'Orbit Sting', appId: 'blender', d: 'A five-second logo sting with orbiting rings.', cover: 5, preview: null, opened: 20160, size: 640 * MB, files: 27, min: 80, spent: 8000, files2: [['orbit_rig.blend', 'scene']] }
];

export async function seedSample(db: Db, userId: string, ownerName: string, ownerEmail: string, storage: StorageProvider, withWallet = true) {
  const made: Project[] = [];
  for (const s of PROJECTS) {
    const p: Project = {
      id: id(), userId, name: s.name, appId: s.appId, description: s.d, cover: s.cover, showTitleOnCover: true, preview: s.preview, sample: true,
      openedAt: ago(s.opened), sizeBytes: Math.round(s.size), files: s.files, minutesUsed: s.min, spent: s.spent, monthlyLimit: 300000,
      people: [{ name: ownerName + ' (you)', email: ownerEmail, role: 'Owner' }, ...(s.name === 'Ravel Apartment' ? [{ name: 'Anika', email: 'anika@example.com', role: 'Can edit' as const }, { name: 'Ravel Realty', email: 'client@example.com', role: 'Can view' as const }] : [])],
      versions: []
    };
    const notes = ['dusk light pass', 'kitchen props swapped', 'new camera path for walkthrough', 'client feedback round 2', 'first full lighting'];
    const n = s.name === 'Ravel Apartment' ? 12 : 3;
    for (let v = n; v >= Math.max(1, n - 4); v--) p.versions.push({ id: 'v' + v, note: notes[(n - v) % notes.length], at: ago(s.opened + (n - v) * 2880), sizeBytes: Math.round(s.size * 0.18) });
    db.projects.push(p);
    made.push(p);
    for (const [f, kind] of s.files2) {
      await storage.put(userId, `Projects/${s.name}/${f}`, Buffer.from(`Cura sample file (${kind}). The real file lives on your Cloud Drive once storage is connected.\n`));
    }
  }
  await storage.put(userId, 'Textures/textures_pack.zip', Buffer.from('Cura sample file\n'));
  await storage.mkdir(userId, 'Renders');
  await storage.mkdir(userId, 'Shared with me');

  const ravel = made[0], tide = made[2];
  const R = (p: Project, name: string, frames: number, done: number, state: Render['state'], min: number, error?: string): Render =>
    ({ id: id(), userId, projectId: p.id, name, frames, done, state, cost: done * 120, error, createdAt: ago(min) });
  db.renders.unshift(
    R(ravel, 'Balcony loop', 120, 0, 'queued', 30),
    R(ravel, 'Kitchen stills', 50, 31, 'rendering', 60),
    R(ravel, 'Bedroom stills', 30, 12, 'failed', 600, 'GPU lost (simulated)'),
    R(tide, 'Tidepool hero', 1, 1, 'done', 900),
    R(ravel, 'Ravel walkthrough', 240, 240, 'done', 200)
  );

  const S = (p: Project, appId: string, min: number, len: number, rate: number, reason: string): Session =>
    ({ id: id(), userId, appId, projectId: p.id, machineId: '', ratePerHour: rate, startedAt: ago(min), endedAt: ago(min - len), billedMinutes: len, cost: Math.round((rate / 60) * len), state: 'stopped', stopReason: reason, idleMinutes: 0, minutesSinceHeartbeat: 0 });
  db.sessions.push(S(ravel, 'blender', 200, 47, 6000, 'Stopped by you'), S(made[1], 'resolve', 1500, 77, 7500, 'Idle for 20 minutes'), S(tide, 'blender', 2900, 95, 6000, 'Stopped by you'));

  db.notices.unshift(
    { id: id(), userId, kind: 'render', title: 'Render finished · Ravel walkthrough', body: '240 frames, ₹288.00.', at: ago(200), read: false },
    { id: id(), userId, kind: 'session', title: 'DaVinci Resolve stopped: Idle for 20 minutes', body: 'The session ran 77 min and cost ₹96.25. Your work on Cloud Drive is saved.', at: ago(1423), read: true }
  );
  if (!withWallet) return;
  // Wallet history, oldest first, so balances add up to ₹1,240.50.
  const hist: [number, string, number, boolean?][] = [
    [23040, 'Test credits added · UPI', 200000, true],
    [10000, 'Resolve session · Kiln Ceramics Ad · 13 min', -1625],
    [8600, 'Blender session · Monsoon Title · 193 min', -19300],
    [8400, 'Render · Monsoon Title · Rain test, 7 frames', -840],
    [4320, 'Blender session · Tidepool Spin · 95 min', -9500],
    [1500, 'Resolve session · Lantern Short · 77 min · idle for 20 minutes', -9625],
    [1440, 'Render · Ravel Apartment · Bedroom stills, 12 frames (failed)', -1440],
    [200, 'Render · Ravel Apartment · Ravel walkthrough, 240 frames', -28800],
    [150, 'Blender session · Ravel Apartment · 47 min', -4700],
    [100, 'Render · Tidepool Spin · Tidepool hero, 1 frame', -120]
  ];
  let bal = 0;
  const rows = hist.map(([m, what, amount, sim]) => { bal += amount; return { id: id(), userId, at: ago(m), what, amount, balanceAfter: bal, simulated: !!sim }; });
  if (bal !== 124050) throw new Error('sample wallet history must end at ₹1,240.50');
  db.txns.unshift(...rows.reverse());
  db.wallets[userId] = 124050;
}

/** Remove every sample project, its renders and files. */
export async function removeSample(db: Db, userId: string, storage: StorageProvider) {
  const sample = db.projects.filter((p) => p.userId === userId && p.sample);
  const ids = new Set(sample.map((p) => p.id));
  for (const p of sample) await storage.remove(userId, 'Projects/' + p.name).catch(() => {});
  await storage.remove(userId, 'Textures/textures_pack.zip').catch(() => {});
  db.projects = db.projects.filter((p) => !ids.has(p.id));
  db.renders = db.renders.filter((r) => !ids.has(r.projectId));
  db.sessions = db.sessions.filter((s) => !(s.projectId && ids.has(s.projectId) && s.state === 'stopped'));
  return sample.length;
}
