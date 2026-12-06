import { useEffect, useRef, useState } from 'react';
import { api, ApiError, download, uploadFile, type DriveEntry, type Render, type Session } from '../api';
import { ago, bytes, coverArt, duration, rupees, when } from '../format';
import { Block, Glass, Icon, Media, PBar, ProjectCard, Strong, Table, Tiles, useCura } from '../ui';
import { RenderRow, RENDER_COLS, RENDER_HEAD } from './Renders';

const TABS = ['Overview', 'Files', 'Setup', 'Versions', 'Renders', 'People & activity'] as const;
type Tab = typeof TABS[number];

export default function ProjectPage() {
  const { projects, apps, sel, go, open, launch, status, refresh, toast } = useCura();
  const p = projects.find((x) => x.id === sel);
  const [tab, setTab] = useState<Tab>('Overview');
  const [files, setFiles] = useState<DriveEntry[]>([]);
  const [renders, setRenders] = useState<Render[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [menu, setMenu] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folder = p ? 'Projects/' + p.name : '';

  const load = () => {
    if (!p) return;
    api<{ entries: DriveEntry[] }>('GET', '/drive?path=' + encodeURIComponent(folder)).then((r) => setFiles(r.entries)).catch(() => setFiles([]));
    api<Render[]>('GET', '/renders').then((r) => setRenders(r.filter((x) => x.projectId === p.id))).catch(() => {});
    api<Session[]>('GET', '/sessions').then((r) => setSessions(r.filter((x) => x.projectId === p.id))).catch(() => {});
  };
  useEffect(load, [p?.id, status?.rendering, status?.session?.id]);

  if (!p) return <div className="body" style={{ paddingTop: 120 }}><div className="empty">This project no longer exists. <button className="textlink red" onClick={() => go('projects')}>Back to projects</button></div></div>;
  const app = apps.find((a) => a.id === p.appId);
  const short = app?.name.replace('DaVinci ', '') ?? '';
  const pct = p.monthlyLimit ? Math.min(100, Math.round((p.spent / p.monthlyLimit) * 100)) : 0;

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    try { for (const f of Array.from(list)) await uploadFile(folder + '/' + f.name, f); toast(`Uploaded ${list.length} file${list.length > 1 ? 's' : ''} to D:\\${folder.replace(/\//g, '\\')}.`); }
    catch (e) { toast((e as ApiError).message, true); }
    await refresh(); load();
  };
  const patch = async (b: Record<string, unknown>) => { try { await api('PATCH', '/projects/' + p.id, b); await refresh(); } catch (e) { toast((e as ApiError).message, true); } };
  const del = async () => {
    if (!window.confirm(`Delete the project "${p.name}"? Its files stay in Cloud Drive.`)) return;
    await api('DELETE', '/projects/' + p.id); await refresh(); go('projects');
  };
  const rename = async () => {
    const n = window.prompt('New name', p.name);
    if (n && n.trim() && n !== p.name) await patch({ name: n.trim() });
  };

  const fileRows = files.map((f) => ({
    key: f.path,
    cells: [
      f.name.endsWith('.blend') || f.name.endsWith('.drp') ? <Strong t={f.name} /> : f.name,
      f.isFolder ? <span className="dim">Folder</span> : <span className="dim">{f.name.includes('.') ? '.' + f.name.split('.').pop() : 'file'}</span>,
      <span className="dim">{bytes(f.size)}</span>, <span className="dim">{f.modifiedAt ? when(f.modifiedAt) : '—'}</span>,
      f.isFolder ? <button className="btn xs end" onClick={() => go('drive', f.path)}>Open</button> : <button className="btn xs end" onClick={() => download('/drive/file?path=' + encodeURIComponent(f.path), f.name)}>Download</button>
    ]
  }));

  const body: Record<Tab, JSX.Element> = {
    Overview: <>
      <Block span={8} title="Latest render" link="Render queue ›" onLink={() => go('renders')}>
        {renders[0] ? (
          <div style={{ position: 'relative', height: 270, borderRadius: 8, overflow: 'hidden', background: coverArt(p.cover ?? 0) }}>
            <Media p={p} cover={false} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,.85))' }} />
            <span className={`chip ${renders[0].state === 'rendering' ? 'live' : renders[0].state === 'done' ? 'ok' : renders[0].state === 'failed' ? 'bad' : 'grey'}`} style={{ position: 'absolute', left: 16, top: 16 }}>{renders[0].state} · {Math.round((renders[0].done / renders[0].frames) * 100)}%</span>
            <div style={{ position: 'absolute', left: 18, right: 18, bottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}><strong style={{ fontSize: 22, fontWeight: 800 }}>{renders[0].name}</strong><span className="mono" style={{ fontSize: 12.5, color: '#C4C4C4' }}>frame {renders[0].done} of {renders[0].frames} · {rupees(renders[0].cost)} so far</span></div>
              <PBar pct={(renders[0].done / renders[0].frames) * 100} live />
            </div>
          </div>
        ) : <div className="empty">No renders yet. {p.appId === 'blender' ? <button className="textlink red" onClick={() => open({ kind: 'newRender', projectId: p.id })}>Start a render</button> : 'Cloud renders are for Blender projects for now.'}</div>}
      </Block>
      <Block span={4} title="This project">
        <Tiles items={[{ l: 'Total time', v: duration(p.minutesUsed) }, { l: 'Total spent', v: rupees(p.spent, false) }, { l: 'Renders', v: String(renders.length) }, { l: 'Versions', v: String(p.versions.length) }]} />
      </Block>
      <Block span={7} title="Recent sessions" link="See all ›" onLink={() => setTab('People & activity')}>
        <Table cols="120px minmax(0, 1fr) 90px" empty="No sessions yet." rows={sessions.slice(0, 4).map((s) => ({ key: s.id, cells: [<span className="dim">{when(s.startedAt)}</span>, `${apps.find((a) => a.id === s.appId)?.name} · ${s.billedMinutes} min${s.stopReason && s.stopReason !== 'Stopped by you' ? ' · ' + s.stopReason : ''}`, <span className="dim end">{rupees(s.cost)}</span>] }))} />
      </Block>
      <Block span={5} title="Storage on D:" note={bytes(p.sizeBytes) + ' total'}>
        <Table cols="minmax(0, 1fr) 80px" empty="No files yet." rows={files.slice(0, 5).map((f) => ({ key: f.path, cells: [<Strong t={f.name} />, <span className="dim end">{bytes(f.size)}</span>] }))} />
      </Block>
    </>,
    Files: <Block title={'D:\\' + folder.replace(/\//g, '\\')} note={files.length + ' items'} action={<><input ref={fileInput} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} /><button className="btn sm primary" onClick={() => fileInput.current?.click()}>Upload files</button></>}>
      <Table cols="minmax(0, 1fr) 110px 110px 150px 100px" head={['Name', 'Type', 'Size', 'Modified', '']} empty="This folder is empty. Upload your scene or media files." rows={fileRows} />
    </Block>,
    Setup: <>
      <Block span={7} title="App and machine">
        <Table cols="minmax(0, 1fr) 230px" rows={[
          ['Opens with', `${app?.name} ${app?.version}`], ['GPU', 'NVIDIA L4 · 24 GB (simulated)'], ['Region', 'Mumbai']
        ].map(([a, b]) => ({ key: a, cells: [a, <span className="dim end">{b}</span>] }))} />
      </Block>
      <Block span={5} title="Spending limit">
        <div className="field"><label htmlFor="lim">Monthly limit for this project (₹, 0 = none)</label>
          <input id="lim" className="input" type="number" min={0} defaultValue={p.monthlyLimit / 100} onBlur={(e) => patch({ monthlyLimit: Math.max(0, Math.round(Number(e.target.value) * 100)) })} />
        </div>
        <ul className="bullets"><li>Sessions always stop at ₹0 and after 5 minutes offline.</li><li>At this limit the session stops and your work on D: is kept.</li></ul>
      </Block>
    </>,
    Versions: <Block title="Saved versions" action={<button className="btn sm primary" onClick={async () => { const note = window.prompt('Note for this version', ''); if (note === null) return; await api('POST', `/projects/${p.id}/versions`, { note }); await refresh(); }}>Save version now</button>}>
      <Table cols="90px minmax(0, 1fr) 150px 110px" head={['Version', 'Note', 'Saved', 'Size']} empty="No saved versions yet." rows={p.versions.map((v, i) => ({ key: v.id, cells: [<Strong t={v.id} />, v.note, <span className="dim">{when(v.at)}</span>, i === 0 ? <span className="chip grey">Current</span> : <span className="dim">{bytes(v.sizeBytes)}</span>] }))} />
    </Block>,
    Renders: <Block title="Renders of this project" action={p.appId === 'blender' && <button className="btn sm primary" onClick={() => open({ kind: 'newRender', projectId: p.id })}>New render</button>}>
      <Table cols={RENDER_COLS} head={RENDER_HEAD} empty="No renders yet." rows={renders.map((r) => RenderRow(r, load))} />
    </Block>,
    'People & activity': <>
      <Block span={5} title="People" note="Sharing comes with real accounts">
        <Table cols="minmax(0, 1fr) 100px" empty="Only you." rows={(p.people ?? []).map((u) => ({ key: u.email, cells: [<Strong t={u.name} sub={u.email} />, <span className="chip grey end">{u.role}</span>] }))} />
      </Block>
      <Block span={7} title="Activity">
        <Table cols="140px minmax(0, 1fr)" empty="No activity yet." rows={[
          ...p.versions.map((v) => ({ at: v.at, key: 'v' + v.id, t: `Saved version ${v.id} · ${v.note}` })),
          ...renders.map((r) => ({ at: r.createdAt, key: 'r' + r.id, t: `Render ${r.name} · ${r.state}` })),
          ...sessions.map((x) => ({ at: x.startedAt, key: 's' + x.id, t: `${apps.find((a) => a.id === x.appId)?.name} session · ${x.billedMinutes} min` }))
        ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12).map((x) => ({ key: x.key, cells: [<span className="dim">{when(x.at)}</span>, <span className="wrap">{x.t}</span>] }))} />
      </Block>
      <Block title="Sessions">
      <Table cols="140px minmax(0, 1fr) 90px" empty="No sessions yet." rows={sessions.map((s) => ({ key: s.id, cells: [<span className="dim">{when(s.startedAt)}</span>, <span className="wrap">{`${apps.find((a) => a.id === s.appId)?.name} · ${s.billedMinutes} min · ${s.state === 'stopped' ? s.stopReason : 'running'}`}</span>, <span className="dim end">{rupees(s.cost)}</span>] }))} />
    </Block></>
  };

  const counts: Partial<Record<Tab, number>> = { Files: files.length, Versions: p.versions.length, Renders: renders.length };
  return (
    <>
      <section className="hero" aria-label="Project cover" style={{ height: 660 }}>
        <div className="slide on motion-ok"><Media p={p} /></div>
        <div className="shade-l" /><div className="shade-b" />
        <div className="text" style={{ bottom: 124, width: 700 }}>
          <span className="kicker">Projects / {short}</span>
          <h1 className="cover" style={{ fontSize: p.name.length > 14 ? 92 : 104 }}>{p.name}</h1>
          <div className="facts"><span className="tag">{app?.name} {app?.version}</span><span>{bytes(p.sizeBytes)}</span><span>·</span><span>Opened {ago(p.openedAt)}</span>{app?.ratePerHour && <><span>·</span><span>₹{app.ratePerHour / 100}/h</span></>}<span>·</span><span>{p.files} files</span></div>
          {p.description && <p>{p.description}</p>}
          <div className="actions">
            {status?.session?.projectId === p.id
              ? <Glass big primary icon={Icon.window} onClick={() => launch(p.appId, p.id)}>Show {short} window</Glass>
              : <Glass big primary icon={Icon.play} onClick={() => launch(p.appId, p.id)}>Open in {short}</Glass>}
            <Glass big icon={Icon.image} onClick={() => open({ kind: 'cover', projectId: p.id })}>{p.cover == null ? 'Add cover' : 'Change cover'}</Glass>
            <Glass big icon={Icon.info} onClick={() => document.getElementById('project-tabs')?.scrollIntoView({ behavior: 'smooth' })}>Details</Glass>
            {p.appId === 'blender' && <button aria-label="New render" title="New render" className="round glassy" onClick={() => open({ kind: 'newRender', projectId: p.id })}>{Icon.queue}</button>}
            <span style={{ position: 'relative' }}>
              <button aria-label="More actions" aria-expanded={menu} title="Rename, delete" className="round glassy" onClick={() => setMenu(!menu)}>{Icon.more}</button>
              {menu && <span style={{ position: 'absolute', top: 58, left: 0, zIndex: 9, display: 'flex', flexDirection: 'column', minWidth: 160, padding: 6, borderRadius: 8, background: '#1C1C1C', border: '1px solid rgba(255,255,255,.1)' }}>
                <button className="btn xs" style={{ justifyContent: 'flex-start', background: 'transparent' }} onClick={() => { setMenu(false); rename(); }}>Rename</button>
                <button className="btn xs" style={{ justifyContent: 'flex-start', background: 'transparent', color: '#F87171' }} onClick={() => { setMenu(false); del(); }}>Delete project</button>
              </span>}
            </span>
          </div>
        </div>
        <aside aria-label="This month" className="stats-box">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div><div className="lbl">Time used</div><div style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{duration(p.minutesUsed)}</div></div>
            <div><div className="lbl">Spent</div><div style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{rupees(p.spent, false)}</div></div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: 'var(--muted)' }}><span>Project spending limit</span><span className="mono">{p.monthlyLimit ? `${rupees(p.spent, false)} / ${rupees(p.monthlyLimit, false)}` : 'None'}</span></div>
            <PBar pct={pct} />
          </div>
        </aside>
      </section>
      <nav id="project-tabs" className="tabs" aria-label="Project sections" role="tablist">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>{t}{counts[t] ? <span className="count">{counts[t]}</span> : null}</button>)}
      </nav>
      <div className="body" style={{ paddingTop: 28 }}>
        {body[tab]}
        {projects.length > 1 && <Block bare title="More projects"><div className="row">{projects.filter((x) => x.id !== p.id).map((x) => <ProjectCard key={x.id} p={x} w={256} h={144} showBar={false} />)}</div></Block>}
      </div>
    </>
  );
}
