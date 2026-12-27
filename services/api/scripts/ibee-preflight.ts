// Operator-only read checks. Never provisions a machine, submits a payment or logs a token.
import { IbeeClient, readIbeeConfig } from '../src/providers/ibee.ts';

try {
  const client = new IbeeClient(readIbeeConfig(process.env));
  await client.preflight();
  const { plans, images } = await client.catalog(process.env.IBEE_SITE_ID || undefined);
  // No VM IPs, credentials or full provider payloads are written.
  const pick = (item: Record<string, unknown>, fields: string[]) => Object.fromEntries(fields.map((f) => [f, item[f]]));
  console.log(JSON.stringify({
    reachable: true, readOnly: true, checkedAt: new Date().toISOString(),
    plans: plans.map((p) => pick(p, ['plan_id','site_id','name','gpu_model','gpu_count','gpu_memory_gb','cpu','ram_mb','hourly_price_minor','currency','available','selectable','pricing_status'])),
    images: images.map((i) => pick(i, ['template_id','name','os_type','os_distro','gpu_compatible','site_ids'])),
    note: 'Advisory catalog only. No capacity reserved and no charges initiated. Confirm full billing terms and approved guest image before a pilot.'
  }, null, 2));
} catch (e) {
  console.error(e instanceof Error ? e.message : 'IBEE read-only preflight failed.');
  process.exitCode = 1;
}
