import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Payment provider. Real one: Razorpay (UPI, cards, net banking).
 * Credits are added only from a verified "payment captured" event, once per payment id.
 */
export interface PaymentEvent { orderId: string; paymentId: string; amount: number; status: 'captured' | 'failed' }

export interface PaymentProvider {
  readonly name: string;
  readonly simulated: boolean;
  createOrder(amount: number, receipt: string): Promise<{ providerOrderId: string }>;
  /** Check the webhook signature over the raw body. */
  verify(rawBody: string, signature: string): boolean;
}

export const signBody = (secret: string, raw: string) => createHmac('sha256', secret).update(raw).digest('hex');

export class MockPayments implements PaymentProvider {
  readonly name = 'mock';
  readonly simulated = true;
  constructor(readonly secret = process.env.PAYMENT_WEBHOOK_SECRET || 'cura-mock-webhook-secret') {}
  async createOrder() { return { providerOrderId: 'order_mock_' + randomUUID().slice(0, 12) }; }
  verify(raw: string, sig: string) {
    const want = Buffer.from(signBody(this.secret, raw));
    const got = Buffer.from(String(sig || ''));
    return want.length === got.length && timingSafeEqual(want, got);
  }
  /** What the payment page would send back. Only the mock can do this. */
  event(e: PaymentEvent) { const raw = JSON.stringify(e); return { raw, signature: signBody(this.secret, raw) }; }
}
