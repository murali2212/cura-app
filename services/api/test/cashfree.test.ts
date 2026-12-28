import test from 'node:test';
import assert from 'node:assert/strict';
import { CashfreeSandboxPayments } from '../src/providers/cashfree.ts';

const config = { clientId: 'test-id', clientSecret: 'test-secret', testPhone: '9999999999' };
const requestId = '12345678-1234-4234-8234-123456789abc';
test('creates only a sandbox link with stable idempotency key and notifications disabled', async () => {
  const bodies: any[] = [];
  const keys: string[] = [];
  const provider = new CashfreeSandboxPayments(config, async (url, options) => {
    assert.equal(url, 'https://sandbox.cashfree.com/pg/links');
    const body = JSON.parse(String(options?.body));
    bodies.push(body); keys.push(new Headers(options?.headers).get('x-idempotency-key')!);
    return Response.json({ link_id: body.link_id, link_currency: 'INR', link_amount: body.link_amount, link_url: 'https://payments-test.cashfree.com/links/test' });
  });
  const one = await provider.createOrder(20000, 'user1', requestId);
  const two = await provider.createOrder(20000, 'user1', requestId);
  assert.deepEqual(one, two); assert.equal(keys[0], keys[1]); assert.deepEqual(bodies[0], bodies[1]);
  assert.equal(bodies[0].link_amount, 200); assert.equal(bodies[0].link_partial_payments, false);
  assert.deepEqual(bodies[0].link_notify, { send_sms: false, send_email: false, send_whatsapp: false });
  assert.equal(provider.simulated, true); assert.equal(provider.verify(), false);
});
test('credits only an exact paid INR link read from the sandbox API', async () => {
  let paid: unknown = 200;
  let status = 'ACTIVE';
  const order = 'reanderly-' + requestId;
  const p = new CashfreeSandboxPayments(config, async () => Response.json({ link_id: order, link_currency: 'INR', link_amount: 200, link_amount_paid: paid, link_status: status, cf_link_id: 'id-1' }));
  assert.equal(await p.reconcile(order, 20000), null);
  status = 'PAID'; paid = 199.99;
  await assert.rejects(p.reconcile(order, 20000), /does not match/);
  paid = 200;
  assert.deepEqual(await p.reconcile(order, 20000), { orderId: order, paymentId: 'cashfree-sandbox-link-id-1', amount: 20000, status: 'captured' });
});
test('rejects non-sandbox checkout URLs and unconfigured sandbox credentials', async () => {
  assert.throws(() => new CashfreeSandboxPayments({ ...config, clientSecret: '' }));
  const p = new CashfreeSandboxPayments(config, async (_u, opts) => {
    const body = JSON.parse(String(opts?.body));
    return Response.json({ link_id: body.link_id, link_currency: 'INR', link_amount: 200, link_url: 'https://payments.cashfree.com/links/live' });
  });
  await assert.rejects(p.createOrder(20000, 'user1', requestId), /Unexpected/);
});

test('sandbox reconciliation through API credits once and preserves order ownership', async () => {
  const { createApp } = await import('../src/app.ts');
  const { Store } = await import('../src/store.ts');
  const { MockGpuProvider } = await import('../src/providers/gpu.ts');
  const { LocalDiskStorage } = await import('../src/providers/storage.ts');
  const { OutboxEmail } = await import('../src/providers/email.ts');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'reanderly-cashfree-'));
  const store = new Store(null);
  let linkId = '';
  let createCalls = 0;
  const payments = new CashfreeSandboxPayments(config, async (url, opts) => {
    if (opts?.method === 'POST') {
      const body = JSON.parse(String(opts.body)); linkId = body.link_id;
      assert.equal(store.db.orders.find(o => o.id === linkId)?.amount, 20000);
      createCalls++;
      if (createCalls === 1) throw new Error('Test timeout after provider accepted the request');
      return Response.json({ link_id: linkId, link_currency: 'INR', link_amount: 200, link_url: 'https://payments-test.cashfree.com/links/test' });
    }
    assert.equal(url, 'https://sandbox.cashfree.com/pg/links/' + linkId);
    return Response.json({ link_id: linkId, cf_link_id: '123', link_currency: 'INR', link_amount: 200, link_amount_paid: 200, link_status: 'PAID' });
  });
  const { app } = createApp({store, gpu:new MockGpuProvider(), storage:new LocalDiskStorage(dir), email:new OutboxEmail(null), payments});
  const server = app.listen(0,'127.0.0.1'); await new Promise<void>((resolve,reject) => { server.once('listening',resolve); server.once('error',reject); });
  const address = server.address(); assert(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const call = async (method:string, path:string, body?:unknown, token?:string) => {
    const res = await fetch(base+path, {method,headers:{...(body!==undefined?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status, body:await res.json() as any};
  };
  try {
    const createUser = async (email:string) => (await call('POST','/auth/signup',{name:'Test',email,dob:'1999-01-01',consents:{service:true},sample:false})).body.token as string;
    const a = await createUser('one@example.invalid'), b = await createUser('two@example.invalid');
    const uncertain = await call('POST','/payments/orders',{amount:20000,requestId},a);
    assert.equal(uncertain.status,503);
    const persistedId = store.db.orders[0].id;
    const order = await call('POST','/payments/orders',{amount:20000,requestId},a);
    assert.equal(order.body.id,persistedId);
    assert.equal(order.status,201); assert(order.body.checkoutUrl); assert.equal(order.body.simulated,true);
    const duplicate = await call('POST','/payments/orders',{amount:20000,requestId},a);
    assert.equal(duplicate.body.id,order.body.id); assert.equal(store.db.orders.length,1); assert.equal(createCalls,2);
    assert.equal((await call('GET','/payments/orders/'+order.body.id,undefined,b)).status,404);
    assert.equal((await call('POST','/payments/orders/'+order.body.id+'/simulate',{},a)).status,404);
    const checked = await call('GET','/payments/orders/'+order.body.id,undefined,a); assert.equal(checked.body.status,'paid');
    await call('GET','/payments/orders/'+order.body.id,undefined,a);
    const wallet = await call('GET','/wallet',undefined,a); assert.equal(wallet.body.balance,20000); assert.equal(wallet.body.txns.length,1);
    assert.equal(wallet.body.txns[0].simulated,true);
  } finally { await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve())); await rm(dir,{recursive:true,force:true}); }
});
