import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { cleanPath, LocalDiskStorage } from '../src/providers/storage.ts';

test('rejects Windows-specific unsafe paths, and permits portable project files', () => {
  for (const unsafe of ['C:/Windows', 'Projects/notes:secret', 'CON.txt', 'a/LPT1', 'a/..', 'a/filename.', 'a/end ', 'a/a?b']) {
    assert.throws(() => cleanPath(unsafe), /bad path/);
  }
  assert.equal(cleanPath('Projects\\Blender project\\model.blend'), 'Projects/Blender project/model.blend');
});

test('project file persists across provider instances, with separate users and exact deletion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reanderly-storage-'));
  try {
    const first = new LocalDiskStorage(root);
    await first.put('user-a', 'Projects/demo/file.blend', Buffer.from('demo project'));
    await first.put('user-a', 'Projects/demo-backup/file.blend', Buffer.from('backup'));
    await first.put('user-b', 'Projects/demo/file.blend', Buffer.from('other user'));
    const recreated = new LocalDiskStorage(root);
    assert.equal((await recreated.get('user-a', 'Projects/demo/file.blend')).toString(), 'demo project');
    await recreated.remove('user-a', 'Projects/demo');
    await assert.rejects(recreated.get('user-a', 'Projects/demo/file.blend'));
    assert.equal((await recreated.get('user-a', 'Projects/demo-backup/file.blend')).toString(), 'backup');
    assert.equal((await recreated.get('user-b', 'Projects/demo/file.blend')).toString(), 'other user');
  } finally { await rm(root, { recursive: true, force: true }); }
});
