import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { emptyDb, Store, StoreUnavailable } from '../src/store.ts';

test('imports legacy data once and prevents stale writers from replacing committed data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reanderly-store-'));
  const legacy = join(dir, 'db.json');
  const source = JSON.stringify({ ...emptyDb(), wallets: { original: 500 } });
  writeFileSync(legacy, source);
  const first = new Store(legacy);
  const stale = new Store(legacy);
  try {
    first.db.wallets.active = 200;
    first.save();
    assert.throws(() => stale.assertAvailable(), StoreUnavailable);
    stale.db.wallets.other = 300;
    assert.throws(() => stale.save(), StoreUnavailable);
    assert.throws(() => stale.assertAvailable(), StoreUnavailable);
    assert.equal(readFileSync(legacy, 'utf8'), source);

    const restoredPath = join(dir, 'restored.json');
    first.backup(restoredPath + '.sqlite');
    const restored = new Store(restoredPath);
    try {
      assert.deepEqual(restored.db.wallets, { original: 500, active: 200 });
    } finally { restored.close(); }
  } finally {
    stale.close();
    first.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('does not expose a database change from a rolled-back transaction', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reanderly-store-rollback-'));
  const legacy = join(dir, 'db.json');
  try {
    const original = new Store(legacy);
    original.db.wallets.active = 400;
    original.save();
    original.close();
    const writer = new DatabaseSync(legacy + '.sqlite');
    writer.exec('BEGIN IMMEDIATE');
    writer.prepare('UPDATE snapshot SET body = ? WHERE id = 1').run(JSON.stringify(emptyDb()));
    writer.close();
    const reopened = new Store(legacy);
    try { assert.equal(reopened.db.wallets.active, 400); }
    finally { reopened.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
