import { useEffect, useRef, useState } from 'react';
import { api, ApiError, download, uploadFile, type DriveEntry } from '../api';
import { bytes, when } from '../format';
import { Block, Icon, PBar, Strong, Table, useCura } from '../ui';
import { PageHead } from './common';

export default function Drive() {
  const { sel, settings, toast, refresh } = useCura();
  const [path, setPath] = useState(sel ?? '');
  useEffect(() => { setPath(sel ?? ''); }, [sel]);
  const [entries, setEntries] = useState<DriveEntry[]>([]);
  const [roots, setRoots] = useState<DriveEntry[]>([]);
  const [used, setUsed] = useState(0);
  const [quota, setQuota] = useState(50 * 1024 ** 3);
  const [uploads, setUploads] = useState<{ name: string; state: 'Uploading' | 'Uploaded' | 'Failed' }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const letter = String(settings.driveLetter || 'D:');

  const load = (p = path) => {
    api<{ entries: DriveEntry[]; used: number; quota: number }>('GET', '/drive?path=' + encodeURIComponent(p)).then((r) => { setEntries(r.entries); setUsed(r.used); setQuota(r.quota); }).catch((e) => toast(e.message, true));
    api<{ entries: DriveEntry[] }>('GET', '/drive?path=').then((r) => setRoots(r.entries.filter((e) => e.isFolder))).catch(() => {});
  };
  useEffect(() => load(path), [path]);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const f of Array.from(files)) {
      setUploads((u) => [{ name: f.name, state: 'Uploading' }, ...u]);
      try { await uploadFile((path ? path + '/' : '') + f.name, f); setUploads((u) => u.map((x) => (x.name === f.name ? { ...x, state: 'Uploaded' } : x))); }
      catch (e) { setUploads((u) => u.map((x) => (x.name === f.name ? { ...x, state: 'Failed' } : x))); toast((e as ApiError).message, true); }
    }
    load(); refresh();
  };
  const newFolder = async () => {
    const n = window.prompt('Folder name');
    if (!n?.trim()) return;
    try { await api('POST', '/drive/folder', { path: (path ? path + '/' : '') + n.trim() }); load(); } catch (e) { toast((e as ApiError).message, true); }
  };
  const remove = async (e: DriveEntry) => {
    if (!window.confirm(`Delete ${e.name}${e.isFolder ? ' and everything in it' : ''}? This can't be undone.`)) return;
    try { await api('DELETE', '/drive?path=' + encodeURIComponent(e.path)); load(); refresh(); } catch (er) { toast((er as ApiError).message, true); }
  };
  const crumbs = path ? path.split('/') : [];
  const win = (p: string) => letter + '\\' + p.replace(/\//g, '\\');

  return (
    <>
      <PageHead kicker={`Cloud Drive · ${letter}`} title="Cloud Drive" sub={`Shows on your PC as drive ${letter} once the drive driver is installed. ${bytes(used)} of ${bytes(quota)} used.`}
        actions={<><input ref={input} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} /><button className="btn" onClick={newFolder}>New folder</button><button className="btn primary" onClick={() => input.current?.click()}>Upload</button></>} />
      <div className="body" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}>
        <Block span={3} title="Folders">
          <Table cols="minmax(0, 1fr) 70px" rows={[{ key: '/', cells: [<Strong t={letter + '\\'} />, <span className="dim end">{bytes(used)}</span>], onClick: () => setPath(''), sel: path === '' },
            ...roots.map((f) => ({ key: f.path, cells: [<Strong t={f.name} />, <span className="dim end">{bytes(f.size)}</span>], onClick: () => setPath(f.path), sel: path === f.path || path.startsWith(f.path + '/') }))]} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 6px' }}><PBar pct={(used / quota) * 100} /><span className="dim mono" style={{ fontSize: 12 }}>{bytes(used)} of {bytes(quota)}</span></div>
        </Block>
        <Block span={9} title={win(path)} note={`${entries.length} items`}
          action={path ? <button className="btn sm" onClick={() => setPath(crumbs.slice(0, -1).join('/'))}>{Icon.up} Up</button> : undefined}>
          <Table cols="minmax(0, 1fr) 90px 100px 150px 190px" head={['Name', 'Type', 'Size', 'Modified', '']}
            empty={<>This folder is empty. Drop files here or use <strong>Upload</strong>.</>}
            rows={entries.map((e) => ({
              key: e.path,
              onClick: e.isFolder ? () => setPath(e.path) : undefined,
              cells: [
                e.isFolder ? <Strong t={<>{e.name}</>} /> : e.name,
                <span className="dim">{e.isFolder ? 'Folder' : e.name.includes('.') ? '.' + e.name.split('.').pop() : 'file'}</span>,
                <span className="dim">{bytes(e.size)}</span>, <span className="dim">{e.modifiedAt ? when(e.modifiedAt) : '—'}</span>,
                <span className="end" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  {e.isFolder ? <button className="btn xs" onClick={(ev) => { ev.stopPropagation(); setPath(e.path); }}>Open</button> : <button className="btn xs" onClick={() => download('/drive/file?path=' + encodeURIComponent(e.path), e.name)}>Download</button>}
                  <button className="btn xs danger" onClick={(ev) => { ev.stopPropagation(); remove(e); }}>Delete</button>
                </span>
              ]
            }))} />
        </Block>
        {uploads.length > 0 && (
          <Block title="Transfers">
            <Table cols="minmax(0, 1fr) 240px 140px" head={['File', 'Progress', 'Status']} rows={uploads.slice(0, 8).map((u, i) => ({ key: u.name + i, cells: [<Strong t={u.name} />, <PBar pct={u.state === 'Uploading' ? 50 : 100} live={u.state === 'Uploading'} />, <span className={`chip ${u.state === 'Uploaded' ? 'ok' : u.state === 'Failed' ? 'bad' : 'live'}`}>{u.state}</span>] }))} />
          </Block>
        )}
      </div>
    </>
  );
}
