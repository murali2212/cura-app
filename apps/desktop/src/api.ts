// Talks to the local Reanderly API. Windows desktop sessions persist through the main process.
export const API = (import.meta.env.VITE_API_URL as string) || 'http://127.0.0.1:8787';
const KEY = 'cura.token';

let desktopToken: string | null = null;

export const getToken = () => desktop ? desktopToken : localStorage.getItem(KEY);
export const setToken = (value: string | null) => {
  if (!desktop) {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
    return Promise.resolve();
  }
  desktopToken = value;
  return desktop.saveSession(value).catch(() => {});
};

export async function restoreDesktopSession() {
  if (!desktop) return;
  const legacy = localStorage.getItem(KEY);
  localStorage.removeItem(KEY);
  desktopToken = await desktop.loadSession().catch(() => null);
  if (!desktopToken && legacy) await setToken(legacy);
}

export class ApiError extends Error {
  constructor(public status: number, msg: string, public code?: string) { super(msg); }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  const t = getToken();
  if (t) headers.authorization = 'Bearer ' + t;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch {
    throw new ApiError(0, 'Cura can’t reach its service. Is the API running? (npm run dev)');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && t && getToken() === t) { setToken(null); window.dispatchEvent(new Event('cura:signed-out')); }
    throw new ApiError(res.status, data.error || 'Something went wrong.', data.code);
  }
  return data as T;
}

export async function uploadFile(path: string, file: File) {
  const res = await fetch(API + '/drive/file?path=' + encodeURIComponent(path), { method: 'PUT', headers: { authorization: 'Bearer ' + getToken(), 'content-type': 'application/octet-stream' }, body: file });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error || 'Upload failed.');
}

export async function download(path: string, name: string) {
  const res = await fetch(API + path, { headers: { authorization: 'Bearer ' + getToken() } });
  if (!res.ok) throw new ApiError(res.status, 'Download failed.');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---- shapes returned by the API ----
export interface User { id: string; name: string; email: string; createdAt: string; lang?: 'en' | 'hi'; nominee?: { name: string; email: string; relation: string } }
export interface App { id: string; name: string; version: string; versions: string[]; ratePerHour: number | null; status: 'available' | 'coming_soon' | 'planned'; art: string }
export interface Person { name: string; email: string; role: string; lastSeenAt?: string }
export interface Project { id: string; name: string; appId: string; description: string; cover: number | null; showTitleOnCover: boolean; openedAt: string; sizeBytes: number; files: number; minutesUsed: number; spent: number; monthlyLimit: number; preview?: string | null; sample?: boolean; people?: Person[]; versions: { id: string; note: string; at: string; sizeBytes: number }[] }
export interface Session { id: string; appId: string; app?: string; project?: string | null; projectId: string | null; state: 'starting' | 'running' | 'stopping' | 'cleanup_pending' | 'stopped'; simulated?: boolean; startedAt: string; endedAt?: string; billedMinutes: number; cost: number; ratePerHour: number; stopReason?: string }
export interface Notice { id: string; kind: 'breach' | 'inactivity' | 'session' | 'render' | 'credit' | 'grievance' | 'payment'; title: string; body: string; at: string; read: boolean }
export interface Status { balance: number; minutesLeft: number; lowCredit: boolean; session: Session | null; lastStopped: Session | null; rendering: string; unread: number; alerts: Notice[] }
export interface Render { id: string; projectId: string; project: string; name: string; frames: number; done: number; state: 'queued' | 'rendering' | 'done' | 'failed' | 'cancelled'; cost: number; error?: string; createdAt: string }
export interface Txn { id: string; at: string; what: string; amount: number; balanceAfter: number; simulated?: boolean }
export interface DriveEntry { name: string; path: string; isFolder: boolean; size: number; modifiedAt: string }
export interface SearchHit { kind: 'Project' | 'Version' | 'Render' | 'File' | 'Folder'; title: string; sub: string; projectId?: string; path?: string }
export interface Order { id: string; amount: number; method: string; status: 'created' | 'paid' | 'failed'; simulated?: boolean; provider?: string; checkoutUrl?: string }
export type Settings = Record<string, boolean | string | number>;

/** What the Electron shell offers (electron/preload.cjs). Absent in a plain browser. */
export interface Desktop {
  desktop: true;
  platform: string;
  loadSession(): Promise<string | null>;
  saveSession(value: string | null): Promise<void>;
  idleSeconds(): Promise<number>;
  sessionUpdate(s: { app: string; project: string | null; startedAt: string; cost: number; ratePerHour: number } | null): void;
  onStopRequest(fn: () => void): () => void;
  setStartWithWindows(on: boolean): void;
  setOverlay(on: boolean): void;
  openGoogleAuth(url: string): Promise<void>;
  openCashfreeCheckout(url: string): Promise<void>;
}
export const desktop = (window as unknown as { cura?: Desktop }).cura;
