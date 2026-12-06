import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Email sender. Real one: AWS SES (Mumbai). The mock writes to data/outbox.log. */
export interface EmailProvider { send(to: string, subject: string, body: string): void }

export class OutboxEmail implements EmailProvider {
  sent: { to: string; subject: string; body: string; at: string }[] = [];
  constructor(private file: string | null) {}
  send(to: string, subject: string, body: string) {
    const m = { to, subject, body, at: new Date().toISOString() };
    this.sent.push(m);
    if (this.file) { mkdirSync(dirname(this.file), { recursive: true }); appendFileSync(this.file, JSON.stringify(m) + '\n'); }
  }
}
