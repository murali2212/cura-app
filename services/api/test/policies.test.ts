import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  policyManifest, POLICY_VERSION, PolicyAcknowledgementError,
  recordPolicyAcknowledgement, listPolicyAcknowledgements, type PolicyAcknowledgement
} from '../src/policies.ts';

describe('draft policy manifest', () => {
  it('is versioned, explicitly a draft, and includes required review blockers and documents', () => {
    const m = policyManifest();
    assert.equal(m.status, 'draft');
    assert.equal(m.version, POLICY_VERSION);
    assert.ok(m.publicationBlockers.length >= 4);
    assert.ok(m.operator.name.includes('not yet confirmed'));
    assert.deepEqual(m.documents.map((d) => d.id), [
      'terms', 'privacy', 'acceptable-use', 'billing', 'retention', 'availability', 'licensing', 'cookies', 'security'
    ]);
    assert.equal(new Set(m.documents.map((d) => d.id)).size, m.documents.length);
    for (const d of m.documents) assert.ok(d.paragraphs.length > 0);
  });
  it('returns independent copies so caller modifications do not mutate the source', () => {
    policyManifest().documents.splice(0, 1);
    assert.equal(policyManifest().documents[0].id, 'terms');
  });
});
describe('draft policy acknowledgement', () => {
  it('requires an explicit acknowledgement and the exact current version', () => {
    const records: PolicyAcknowledgement[] = [];
    for (const submitted of [undefined, null, {}, { acknowledged: 'true', version: POLICY_VERSION }, { version: POLICY_VERSION, acknowledged: false }]) {
      assert.throws(() => recordPolicyAcknowledgement(records, 'user-a', submitted), (e) =>
        e instanceof PolicyAcknowledgementError && e.status === 400);
    }
    assert.throws(() => recordPolicyAcknowledgement(records, 'user-a', { version: 'old', acknowledged: true }), (e) =>
      e instanceof PolicyAcknowledgementError && e.status === 409);
    assert.deepEqual(records, []);
  });
  it('records once per user/version, keeps old records, scopes results, and ignores attacker metadata', () => {
    const old: PolicyAcknowledgement = { id: 'old', userId: 'user-a', version: 'old-version', kind: 'demo_acknowledgement', at: '2026-01-01T00:00:00.000Z' };
    const records = [old];
    const r = recordPolicyAcknowledgement(records, 'user-a', {
      version: POLICY_VERSION, acknowledged: true, userId: 'user-b', kind: 'terms_accepted', at: 'forged'
    });
    assert.equal(r.created, true);
    assert.equal(r.record.userId, 'user-a');
    assert.equal(r.record.kind, 'demo_acknowledgement');
    assert.notEqual(r.record.at, 'forged');
    assert.equal(records[0], old);
    const again = recordPolicyAcknowledgement(records, 'user-a', { version: POLICY_VERSION, acknowledged: true });
    assert.equal(again.created, false);
    assert.deepEqual(again.record, r.record);
    assert.equal(records.length, 2);
    recordPolicyAcknowledgement(records, 'user-b', { version: POLICY_VERSION, acknowledged: true });
    assert.equal(listPolicyAcknowledgements(records, 'user-a').length, 2);
    assert.equal(listPolicyAcknowledgements(records, 'user-b').length, 1);
    assert.equal(listPolicyAcknowledgements(records, 'unknown').length, 0);
    listPolicyAcknowledgements(records, 'user-a')[0].version = 'tampered';
    assert.equal(records[0].version, 'old-version');
  });
});
