import { createHash } from 'node:crypto';
import type { PaymentEvent, PaymentProvider } from './payments.ts';

const HOST = 'https://sandbox.cashfree.com/pg';
const VERSION = '2025-01-01';
type LinkResponse = {
  link_id?: unknown; cf_link_id?: unknown; link_status?: unknown; link_currency?: unknown;
  link_amount?: unknown; link_amount_paid?: unknown; link_url?: unknown;
};
const paise = (value: unknown) => {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN;
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) return NaN;
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) ? amount : NaN;
};
const checkoutUrl = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Cashfree checkout URL missing');
  const url = new URL(value);
  if (url.origin !== 'https://payments-test.cashfree.com' || url.username || url.password || !url.pathname.startsWith('/links/')) {
    throw new Error('Unexpected Cashfree sandbox checkout URL');
  }
  return url.href;
};
function stableUuid(seed: string) {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Real Cashfree sandbox API only. These links and credits have no monetary value.
 * Read-back via authenticated provider API is authoritative; frontend redirects
 * and unverified webhooks never credit an account. */
export class CashfreeSandboxPayments implements PaymentProvider {
  readonly name = 'cashfree_sandbox';
  readonly simulated = true;
  constructor(private config: { clientId: string; clientSecret: string; testPhone: string }, private request = fetch) {
    if (!config.clientId || !config.clientSecret || !/^\d{10}$/.test(config.testPhone)) {
      throw new Error('PAYMENT_PROVIDER=cashfree_sandbox requires Cashfree sandbox credentials and a designated test phone');
    }
  }

  private async call(path: string, init?: RequestInit): Promise<LinkResponse> {
    const result = await this.request(HOST + path, {
      ...init, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {
        'x-client-id': this.config.clientId, 'x-client-secret': this.config.clientSecret,
        'x-api-version': VERSION, accept: 'application/json', 'content-type': 'application/json',
        ...init?.headers
      }
    });
    if (!result.ok) throw new Error(`Cashfree sandbox request failed (HTTP ${result.status})`);
    return await result.json() as LinkResponse;
  }

  orderIdForRequest(amount: number, receipt: string, requestId: string) {
    return 'reanderly-' + stableUuid([receipt, requestId, amount].join('\0'));
  }

  async createOrder(amount: number, receipt: string, requestId?: string) {
    if (!Number.isSafeInteger(amount) || amount <= 0 || !requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error('Invalid sandbox payment request');
    const linkId = this.orderIdForRequest(amount, receipt, requestId);
    const key = linkId.slice('reanderly-'.length);
    const link = await this.call('/links', {
      method: 'POST',
      headers: { 'x-idempotency-key': key },
      body: JSON.stringify({
        link_id: linkId, link_amount: amount / 100, link_currency: 'INR',
        customer_details: { customer_name: 'Reanderly sandbox tester', customer_phone: this.config.testPhone },
        link_purpose: 'Reanderly sandbox credits (no actual payment)',
        link_partial_payments: false, link_auto_reminders: false,
        link_notify: { send_sms: false, send_email: false, send_whatsapp: false }
        // Use the provider's sandbox-default expiry so retries remain byte-for-byte identical.
      })
    });
    if (link.link_id !== linkId || link.link_currency !== 'INR' || paise(link.link_amount) !== amount) {
      throw new Error('Cashfree sandbox order response did not match request');
    }
    return { providerOrderId: linkId, checkoutUrl: checkoutUrl(link.link_url) };
  }

  async reconcile(orderId: string, amount: number): Promise<PaymentEvent | null> {
    if (!/^reanderly-[0-9a-f-]{36}$/.test(orderId)) throw new Error('Invalid sandbox order');
    const link = await this.call('/links/' + encodeURIComponent(orderId));
    if (link.link_id !== orderId || link.link_currency !== 'INR' || paise(link.link_amount) !== amount) {
      throw new Error('Cashfree sandbox status does not match order');
    }
    if (link.link_status !== 'PAID') return null; // pending/expired/canceled link receives no credit
    if (paise(link.link_amount_paid) !== amount || typeof link.cf_link_id !== 'string' && typeof link.cf_link_id !== 'number') {
      throw new Error('Cashfree sandbox payment does not match order');
    }
    const paymentId = 'cashfree-sandbox-link-' + String(link.cf_link_id);
    return { orderId, paymentId, amount, status: 'captured' };
  }

  // No webhook endpoint is enabled for sandbox links; poll with provider credentials.
  verify() { return false; }
}
