/**
 * Record a personal-data breach (DPDP Rules 2025, rule 7).
 * Tells every affected user in the app and by email, and writes a report for
 * the Data Protection Board that must be completed and filed within 72 hours.
 *
 *   npm run breach -w services/api -- "What happened" [userId,userId|all]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OutboxEmail } from '../src/providers/email.ts';
import { Store, id, now } from '../src/store.ts';

const [summary, who = 'all'] = process.argv.slice(2);
if (!summary) { console.error('Usage: npm run breach -- "What happened" [userIds|all]'); process.exit(1); }
const dataDir = fileURLToPath(new URL('../data/', import.meta.url));
const store = new Store(dataDir + 'db.json');
const email = new OutboxEmail(dataDir + 'outbox.log');
const ids = who === 'all' ? store.db.users.map((u) => u.id) : who.split(',');
const users = store.db.users.filter((u) => ids.includes(u.id));
const at = now();
const body = `On ${at.slice(0, 10)} we found a security incident that may affect your Cura data: ${summary}. ` +
  'What you can do: sign out of other devices, watch for emails pretending to be Cura, and contact our Grievance Officer from Settings > Privacy. We will update you.';
for (const u of users) {
  store.db.notices.unshift({ id: id(), userId: u.id, kind: 'breach', title: 'Security incident affecting your data', body, at, read: false });
  email.send(u.email, 'Important: security incident at Cura', body);
}
mkdirSync(dataDir + 'breach-reports', { recursive: true });
const reportFile = `${dataDir}breach-reports/${at.replace(/[:.]/g, '-')}.md`;
const due = new Date(Date.now() + 72 * 3600000).toISOString();
writeFileSync(reportFile, `# Breach report for the Data Protection Board\n\nFound: ${at}\nFull report due: ${due} (72 hours)\nUsers told: ${users.length}\n\n## What happened\n${summary}\n\n## To fill in before filing\n- Nature, extent, timing and location of the breach\n- Likely consequences for the people affected\n- What was done to contain it and stop it happening again\n- Name and contact of the person responsible\n`);
store.db.breaches.push({ id: id(), at, summary, affected: users.length, reportFile });
store.save();
console.log(`Told ${users.length} users. Board report draft: ${reportFile} (due ${due}).`);
