// Money is always kept in paise (integer). ₹1 = 100 paise.
export type Paise = number;

export interface User {
  id: string;
  name: string;
  email: string;
  /** Google subject identifier, never an access or refresh token. */
  googleSub?: string;
  // DPDP data minimisation: we never store date of birth, only that the
  // person declared they are 18 or older at sign-up, and when.
  adultDeclaredAt: string;
  createdAt: string;
  lastActiveAt: string;
  inactivityWarnedAt?: string;
  erasureRequestedAt?: string;
  lang?: 'en' | 'hi';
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
  /** Sample preview media key (public/previews/<key>.mp4|jpg). Real machines will stream frames instead. */
  preview?: string | null;
  sample?: boolean;
  people: { name: string; email: string; role: 'Owner' | 'Can edit' | 'Can view' }[];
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
  requestId?: string;
  ratePerHour: Paise;
  startedAt: string;
  billedMinutes: number;
  cost: Paise;
  /** Minutes the user's PC reported no keyboard or mouse input. */
  idleMinutes: number;
  /** Minutes since Cura on the PC last checked in. */
  minutesSinceHeartbeat: number;
  state: 'starting' | 'running' | 'stopping' | 'cleanup_pending' | 'stopped';
  /** Persisted so a changed provider cannot accidentally release a foreign machine. */
  provider?: string;
  simulated?: boolean;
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
  ticket: string;
  userId: string | null;
  email: string;
  subject: string;
  body: string;
  at: string;
  dueAt: string;
  status: 'open' | 'answered';
  reply?: string;
  repliedAt?: string;
}

export interface Notice {
  id: string;
  userId: string;
  kind: 'breach' | 'inactivity' | 'session' | 'render' | 'credit' | 'grievance' | 'payment';
  title: string;
  body: string;
  at: string;
  read: boolean;
}

export interface Order {
  id: string;
  userId: string;
  amount: Paise;
  method: string;
  status: 'created' | 'paid' | 'failed';
  createdAt: string;
  paymentId?: string;
  provider?: string;
  checkoutUrl?: string;
}

export interface Otp { email: string; codeHash: string; expires: string; purpose: 'login' | 'email_change'; userId?: string; tries: number }

export interface Settings {
  [key: string]: boolean | string | number;
}

export interface Db {
  users: User[];
  tokens: Record<string, string>; // token -> userId
  tokenExpiresAt?: Record<string, string>;
  policyAcknowledgements?: import('./policies.ts').PolicyAcknowledgement[];
  consents: ConsentRecord[];
  wallets: Record<string, Paise>;
  txns: Txn[];
  projects: Project[];
  sessions: Session[];
  renders: Render[];
  grievances: Grievance[];
  settings: Record<string, Settings>;
  erasureLog: { userIdHash: string; at: string; reason: string }[];
  notices: Notice[];
  orders: Order[];
  processedPayments: string[];
  otps: Otp[];
  breaches: { id: string; at: string; summary: string; affected: number; reportFile: string }[];
}
