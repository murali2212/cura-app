import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ConsentPurpose } from './types.ts';

export const brand = JSON.parse(readFileSync(fileURLToPath(new URL('../../../brand.json', import.meta.url)), 'utf8'));
export const NOTICE_VERSION: string = brand.privacyNoticeVersion;
export const MIN_AGE: number = brand.minimumAge;

export const PURPOSES: { id: ConsentPurpose; required: boolean; title: string; detail: string }[] = [
  { id: 'service', required: true, title: 'Run my Cura account', detail: 'Use my name, email, files, sessions and payments to provide cloud apps, Cloud Drive, renders and billing. Without this Cura cannot work, so withdrawing it closes the account.' },
  { id: 'product_emails', required: false, title: 'Product emails', detail: 'Send me occasional emails about new apps and features.' },
  { id: 'usage_analytics', required: false, title: 'Usage analytics', detail: 'Use anonymous app usage data (which screens are opened, errors) to improve Cura. No file contents.' }
];

/**
 * Privacy notice under the Digital Personal Data Protection Act, 2023 (s.5).
 * Plain language, itemised. Placeholders in brand.json must be filled and the
 * text reviewed by a lawyer before launch.
 */
export function notice() {
  return {
    version: NOTICE_VERSION,
    fiduciary: { name: brand.legalEntity, address: brand.address, contact: brand.supportEmail },
    dataWeCollect: [
      'Name and email address',
      'A yes/no declaration that you are 18 or older (we do not store your date of birth)',
      'Files you put in Cloud Drive and the projects you create',
      'Session and render history: which app, when, how long, cost',
      'Wallet balance and payment records (card and UPI details stay with the payment provider)',
      'Your consent choices and when you made them'
    ],
    purposes: PURPOSES,
    retention: [
      'Account data and files: kept while your account is open, deleted within 30 days of account deletion.',
      'Payment records: kept for 8 years where Indian tax law requires, with your name and email removed.',
      'Consent records: kept to prove consent, with your name and email removed after deletion.'
    ],
    processors: ['Cloud storage and compute providers in India (Mumbai region) that run your sessions and store your files', 'A payment provider for top-ups'],
    yourRights: [
      'See a summary of your data and download a copy (Settings › Privacy & data)',
      'Correct or update your name and email',
      'Withdraw any consent, as easily as you gave it',
      'Delete your account and data',
      'Nominate someone to exercise these rights if you die or cannot act',
      'Raise a grievance with our Grievance Officer, and if unresolved, complain to the Data Protection Board of India'
    ],
    grievanceOfficer: brand.grievanceOfficer,
    children: `Cura is only for people aged ${MIN_AGE} or older. We do not knowingly process data of children.`,
    languages: 'This notice is in English. Ask the Grievance Officer for a copy in any language in the Eighth Schedule of the Constitution.'
  };
}

/** Age from a YYYY-MM-DD date, on the given day. Used once at sign-up, never stored. */
export function ageOn(dob: string, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCMonth() !== mo - 1 || birth > today) return null;
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() < d)) age--;
  return age;
}

const SALT = process.env.ERASURE_SALT || 'cura-local-dev-salt';
export const pseudonym = (userId: string) => 'erased-' + createHmac('sha256', SALT).update(userId).digest('hex').slice(0, 16);
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
