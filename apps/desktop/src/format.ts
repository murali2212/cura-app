export const rupees = (paise: number, dec = true) =>
  '₹' + (paise / 100).toLocaleString('en-IN', dec ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });

export const bytes = (n: number) => {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i];
};

export const duration = (min: number) => {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} m` : `${m} min`;
};

export const clock = (fromIso: string) => {
  const s = Math.max(0, Math.floor((Date.now() - new Date(fromIso).getTime()) / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':');
};

export const ago = (iso: string) => {
  if (!iso) return '—';
  const d = new Date(iso), diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + ' min ago';
  if (diff < 86400) return Math.floor(diff / 3600) + ' h ago';
  if (diff < 172800) return 'yesterday';
  if (diff < 7 * 86400) return Math.floor(diff / 86400) + ' days ago';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const when = (iso: string) => {
  const d = new Date(iso), today = new Date();
  const t = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.toDateString() === today.toDateString()) return 'Today ' + t;
  const y = new Date(today); y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday ' + t;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' ' + t;
};

/** Cover art presets, from the design. */
export const ARTS = [
  'linear-gradient(160deg,#7A0D13,#140405)',
  'radial-gradient(circle at 30% 70%,#FF4D55,#3A0508 62%)',
  'linear-gradient(200deg,#2B2B2E,#0B0B0C)',
  'radial-gradient(circle at 70% 30%,#D9D9D9,#3A3A3A 70%)',
  'linear-gradient(140deg,#B3121B,#2A0406 60%,#0D0203)',
  'linear-gradient(180deg,#3A3A3A,#121212)'
];
export const NO_COVER = 'repeating-linear-gradient(135deg, #161616 0 14px, #1A1A1A 14px 28px)';
export const HERO_ART = 'radial-gradient(ellipse at 72% 38%, #8E0E15 0%, #3A070A 34%, #0A0A0A 74%)';
export const coverArt = (c: number | null) => (c == null ? NO_COVER : ARTS[c] ?? NO_COVER);

/** Preview media for a project: a looping video, or a still image that slowly zooms. Files live in public/previews. */
export interface Preview { video?: string; poster?: string; image?: string }
const STILLS = new Set(['lantern']);
export const preview = (key?: string | null): Preview | null => {
  if (!key) return null;
  return STILLS.has(key) ? { image: `./previews/${key}.jpg` } : { video: `./previews/${key}.mp4`, poster: `./previews/${key}-poster.jpg` };
};
