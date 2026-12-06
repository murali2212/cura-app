import { useEffect, useState } from 'react';
import { api, type DriveEntry, type Render } from '../api';
import { ARTS, HERO_ART, ago, bytes, clock } from '../format';
import { AppCard, Block, Icon, ProjectCard, useCura } from '../ui';

export default function Home() {
  const { projects, apps, status, go, open, launch, user } = useCura();
  const [renders, setRenders] = useState<Render[]>([]);
  const [files, setFiles] = useState<DriveEntry[]>([]);
  const p = projects[0];
  const app = p && apps.find((a) => a.id === p.appId);

  useEffect(() => {
    api<Render[]>('GET', '/renders').then(setRenders).catch(() => {});
    if (p) api<{ entries: DriveEntry[] }>('GET', '/drive?path=' + encodeURIComponent('Projects/' + p.name)).then((r) => setFiles(r.entries.filter((e) => !e.isFolder))).catch(() => {});
  }, [p?.id, status?.rendering]);

  const s = status?.session;
  return (
    <>
      <section className="hero" aria-label="Continue working" style={{ height: 580 }}>
        <div className="art" style={{ background: HERO_ART }} />
        <div className="glow" />
        <div className="shade-l" /><div className="shade-b" />
        <div className="text" style={{ bottom: 112, width: 620 }}>
          {p ? <>
            <span className="kicker">Continue working</span>
            <h1 className="home">{p.name}</h1>
            <div className="facts"><span className="tag">{app?.name} {app?.version}</span><span>{bytes(p.sizeBytes)}</span><span>·</span><span>Opened {ago(p.openedAt)}</span>{app?.ratePerHour && <><span>·</span><span>₹{app.ratePerHour / 100}/h</span></>}</div>
            {p.description && <p>{p.description}</p>}
            <div className="actions">
              <button className="btn primary big" onClick={() => launch(p.appId, p.id)} disabled={!!s}>{Icon.play}Open in {app?.name.replace('DaVinci ', '')}</button>
              <button className="btn big secondary" onClick={() => go('project', p.id)}>Details</button>
            </div>
          </> : <>
            <span className="kicker">Welcome, {user.name.split(' ')[0]}</span>
            <h1 className="home">Your studio, on a cloud GPU.</h1>
            <p>Run Blender and DaVinci Resolve on powerful cloud machines. Your files live on Cloud Drive, so they're there whichever PC you use.</p>
            <div className="actions">
              <button className="btn primary big" onClick={() => open({ kind: 'newProject' })}>{Icon.plus}Create your first project</button>
              {(status?.balance ?? 0) === 0 && <button className="btn big secondary" onClick={() => open({ kind: 'credits' })}>Add credits</button>}
            </div>
          </>}
        </div>
        {s && <span className="live-badge"><span className="dot-live" />{s.app} running · {clock(s.startedAt)}</span>}
      </section>

      <div className="body home">
        {projects.length > 0 && (
          <Block bare title="Continue working" link="See all ›" onLink={() => go('projects')}>
            <div className="row">{projects.map((x) => <ProjectCard key={x.id} p={x} w={256} h={144} />)}</div>
          </Block>
        )}
        <Block bare title="Your apps" link="See all ›" onLink={() => go('apps')}>
          <div className="row">{apps.map((a) => <AppCard key={a.id} a={a} w={168} h={226} />)}</div>
        </Block>
        {renders.length > 0 && (
          <Block bare title="Renders" link="See all ›" onLink={() => go('renders')}>
            <div className="row">
              {renders.slice(0, 8).map((r, i) => (
                <article key={r.id} tabIndex={0} className="card" style={{ width: 300, height: 124, cursor: 'pointer' }} onClick={() => go('renders')}>
                  <div className="art" style={{ background: ARTS[i % ARTS.length] }} /><div className="scrim" />
                  <span className="badge">{{ queued: 'Queued', rendering: 'Rendering', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }[r.state]}</span>
                  <div className="cap" style={{ gap: 3 }}><strong style={{ fontSize: 15, fontWeight: 800 }}>{r.name}</strong><span className="meta mono">{r.project} · {r.done} of {r.frames} frames</span></div>
                  <div className="bar"><div style={{ width: (r.done / r.frames) * 100 + '%' }} /></div>
                </article>
              ))}
            </div>
          </Block>
        )}
        {files.length > 0 && (
          <Block bare title="Recent files" link="See all ›" onLink={() => go('drive')}>
            <div className="row">
              {files.slice(0, 10).map((f, i) => {
                const ext = f.name.includes('.') ? '.' + f.name.split('.').pop() : 'file';
                return (
                  <article key={f.path} tabIndex={0} className="card" style={{ width: 150, height: 108, cursor: 'pointer', border: '1px solid rgba(255,255,255,.06)' }} onClick={() => go('drive')}>
                    <span className={`ext${i % 3 === 0 ? ' red' : ''}`}>{ext}</span>
                    <div className="cap" style={{ left: 12, right: 12, bottom: 10, gap: 2 }}><strong style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</strong><span className="mono muted" style={{ fontSize: 11.5 }}>{bytes(f.size)}</span></div>
                  </article>
                );
              })}
            </div>
          </Block>
        )}
      </div>
    </>
  );
}
