/**
 * Answer a privacy complaint (DPDP s.13). Replies must go out within 30 days.
 *
 *   npm run grievances -w services/api                      list open tickets
 *   npm run grievances -w services/api -- CUR-1001 "Reply"  answer one
 */
import { fileURLToPath } from 'node:url';
import { OutboxEmail } from '../src/providers/email.ts';
import { Store, id, now } from '../src/store.ts';

const dataDir = fileURLToPath(new URL('../data/', import.meta.url));
const store = new Store(dataDir + 'db.json');
const [ticket, reply] = process.argv.slice(2);
if (!ticket) {
  for (const g of store.db.grievances.filter((x) => x.status === 'open')) console.log(`${g.ticket}  due ${g.dueAt.slice(0, 10)}  ${g.email}  ${g.subject}`);
  process.exit(0);
}
const g = store.db.grievances.find((x) => x.ticket === ticket);
if (!g || !reply) { console.error('Unknown ticket or empty reply.'); process.exit(1); }
g.status = 'answered'; g.reply = reply; g.repliedAt = now();
new OutboxEmail(dataDir + 'outbox.log').send(g.email, `Reply to your Cura complaint ${g.ticket}`, reply);
if (g.userId) store.db.notices.unshift({ id: id(), userId: g.userId, kind: 'grievance', title: `Reply to ${g.ticket}`, body: reply, at: now(), read: false });
store.save();
console.log(`Answered ${g.ticket}.`);
