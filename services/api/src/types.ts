// Money is always kept in paise (integer). ₹1 = 100 paise.
export type Paise = number;

export interface User {
  id: string;
  name: string;
  email: string;
  // DPDP data minimisation: we never store date of birth, only that the
  // person declared they are 18 or older at sign-up, and when.
  adultDeclaredAt: string;
  createdAt: string;
  nominee?: { name: string; email: string; relation: string; at: string };
}

export type ConsentPurpose = 'service' | 'product_emails' | 'usage_analytics';

export interface ConsentRecord {
  id: string;
  userId: string;
  purpose: ConsentPurpose;
  granted: boolean;
  noticeVersion: string;
  at: string;
  via: 'signup' | 'settings';
}

export interface App {
  id: string;
  name: string;
  version: string;
  versions: string[];
  ratePerHour: Paise | null;
  status: 'available' | 'coming_soon' | 'planned';
  art: string;
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  appId: string;
  description: string;
  cover: number | null;
  showTitleOnCover: boolean;
  openedAt: string;
  sizeBytes: number;
  files: number;
  minutesUsed: number;
  spent: Paise;
  monthlyLimit: Paise;
  versions: { id: string; note: string; at: string; sizeBytes: number }[];
}

export interface Session {
  id: string;
  userId: string;
  appId: string;
  projectId: string | null;
  machineId: string;
  ratePerHour: Paise;
  startedAt: string;
  billedMinutes: number;
  cost: Paise;
  state: 'starting' | 'running' | 'stopped';
  stopReason?: string;
  endedAt?: string;
}

export interface Render {
  id: string;
  userId: string;
  projectId: string;
  name: string;
  frames: number;
  done: number;
  state: 'queued' | 'rendering' | 'done' | 'failed' | 'cancelled';
  cost: Paise;
  error?: string;
  createdAt: string;
}

export interface Txn {
  id: string;
  userId: string;
  at: string;
  what: string;
  amount: Paise; // negative = spend
  balanceAfter: Paise;
  simulated?: boolean;
}

export interface Grievance {
  id: string;
  userId: string | null;
  email: string;
  subject: string;
  body: string;
  at: string;
  status: 'open' | 'closed';
}

export interface Settings {
  [key: string]: boolean | string | number;
}

export interface Db {
  users: User[];
  tokens: Record<string, string>; // token -> userId
  consents: ConsentRecord[];
  wallets: Record<string, Paise>;
  txns: Txn[];
  projects: Project[];
  sessions: Session[];
  renders: Render[];
  grievances: Grievance[];
  settings: Record<string, Settings>;
  erasureLog: { userIdHash: string; at: string }[];
}
