import { useEffect, useRef, useState } from 'react';
import { api, type DriveEntry, type Project, type Render } from '../api';
import { ARTS, HERO_ART, ago, bytes, clock } from '../format';
import { AppCard, Block, Glass, Icon, Media, ProjectCard, useCura } from '../ui';

const SLIDE_MS = 5000;

export default function Home() {
  const { projects, apps, status, go, open, user } = useCura();
  const [renders, setRenders] = useState<Render[]>([]);
  const [files, setFiles] = useState<DriveEntry[]>([]);
  const recent = projects.slice(0, 4); // the hero cycles through the 4 most recent projects

  useEffect(() => {
    api<Render[]>('GET', '/renders').then(setRenders).catch(() => {});
    const p = projects[0];
    if (p) api<{ entries: DriveEntry[] }>('GET', '/drive?path=' + encodeURIComponent('Projects/' + p.name)).then((r) => setFiles(r.entries.filter((e) => !e.isFolder))).catch(() => {});
  }, [projects[0]?.id, status?.rendering]);

  return (
    <>
      {recent.length ? <Hero slides={recent} renders={renders} /> : (
        <section className="hero" aria-label="Welcome" style={{ height: 580 }}>
          <div className="art" style={{ background: HERO_ART }} />
          <div className="shade-l" /><div className="shade-b" />
          <div className="text" style={{ bottom: 112, width: 620 }}>
            <span className="kicker">Welcome, {user.name.split(' ')[0]}</span>
            <h1 className="home">Your studio, on a cloud GPU.</h1>
            <p>Run Blender and DaVinci Resolve on powerful cloud machines. Your files live on Cloud Drive, so they’re there whichever PC you use.</p>
            <div className="actions">
              <Glass big chrome primary icon={Icon.plus} onClick={() => open({ kind: 'newProject' })}>Create your first project</Glass>
              {(status?.balance ?? 0) === 0 && <Glass big chrome icon={Icon.wallet} onClick={() => open({ kind: 'credits' })}>Add credits</Glass>}
            </div>
          </div>
        </section>
      )}

      <div className="body home">
        {projects.length > 0 && (
          <Block bare title="Continue working" link="See all ›" onLink={() => go('projects')}>
            <div className="row">{projects.map((x) => <ProjectCard key={x.id} p={x} w={256} h={144} />)}</div>
          </Block>
        )}
        <Block bare title="Your apps" note="Each app opens in its own window · one at a time">
          <div className="row">{apps.map((a) => <AppCard key={a.id} a={a} w={180} h={240} />)}</div>
        </Block>
        {renders.length > 0 && (
          <Block bare title="Renders" link="See all ›" onLink={() => go('renders')}>
            <div className="row">
              {renders.slice(0, 8).map((r, i) => {
                const p = projects.find((x) => x.id === r.projectId);
                return (
                  <article key={r.id} tabIndex={0} aria-label={`${r.name}, ${r.state}`} className="card" style={{ width: 300, height: 124, cursor: 'pointer' }} onClick={() => go('renders')} onKeyDown={(e) => { if (e.key === 'Enter') go('renders'); }}>
                    {p?.preview ? <Media p={p} /> : <div className="art" style={{ background: ARTS[i % ARTS.length] }} />}<div className="scrim" />
                    <span className="badge">{r.state === 'rendering' && <span className="dot-live" />}{{ queued: 'Queued', rendering: 'Rendering', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }[r.state]}</span>
                    <div className="cap" style={{ gap: 3 }}><strong style={{ fontSize: 15, fontWeight: 800 }}>{r.name}</strong><span className="meta mono">{r.project} · {r.done} of {r.frames} frames</span></div>
                    <div className="bar"><div style={{ width: (r.done / r.frames) * 100 + '%' }} /></div>
                  </article>
                );
              })}
            </div>
          </Block>
        )}
        {files.length > 0 && (
          <Block bare title="Recent files" link="See all ›" onLink={() => go('drive', 'Projects/' + projects[0].name)}>
            <div className="row">
              {files.slice(0, 10).map((f, i) => {
                const ext = f.name.includes('.') ? '.' + f.name.split('.').pop() : 'file';
                return (
                  <article key={f.path} tabIndex={0} aria-label={f.name} className="card" style={{ width: 150, height: 108, cursor: 'pointer', border: '1px solid rgba(255,255,255,.06)' }} onClick={() => go('drive', 'Projects/' + projects[0].name)}>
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

/**
 * Hero carousel: 5 s per project, loops forever, 0.8 s crossfade with a gentle
 * zoom-out and the text sliding up. Pauses only while a keyboard user is focused
 * inside it or the window is minimised. Runs even with reduced motion (agreed exception).
 */
function Hero({ slides, renders }: { slides: Project[]; renders: Render[] }) {
  const { apps, status, go, launch } = useCura();
  const [idx, setIdx] = useState(0);
  const [kbFocus, setKbFocus] = useState(false);
  const fill = useRef<HTMLSpanElement>(null);
  const elapsed = useRef(0);
  const i = idx % slides.length;

  useEffect(() => { elapsed.current = 0; }, [idx]);
  useEffect(() => {
    let raf = 0, last = performance.now();
    const step = (t: number) => {
      const dt = t - last; last = t;
      if (!kbFocus && !document.hidden) elapsed.current += dt;
      if (fill.current) fill.current.style.transform = `scaleX(${Math.min(1, elapsed.current / SLIDE_MS)})`;
      if (elapsed.current >= SLIDE_MS) { elapsed.current = 0; setIdx((x) => (x + 1) % slides.length); }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [kbFocus, slides.length]);

  const p = slides[i];
  const app = apps.find((a) => a.id === p.appId);
  const short = app?.name.replace('DaVinci ', '') ?? '';
  const s = status?.session;
  const runningHere = s && s.projectId === p.id;
  const rendering = renders.find((r) => r.state === 'rendering' && r.projectId === p.id);

  return (
    <section className="hero carousel motion-ok" aria-roledescription="carousel" aria-label="Continue working" style={{ height: 600 }}
      onFocus={(e) => setKbFocus(e.target.matches(':focus-visible'))} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setKbFocus(false); }}>
      {slides.map((x, k) => (
        <div key={x.id} className={`slide${k === i ? ' on' : ''}`} aria-hidden={k !== i}>
          <Media p={x} active={k === i} />
        </div>
      ))}
      <div className="shade-l" /><div className="shade-b" />
      <div className="text" key={p.id} style={{ bottom: 112, width: 640 }} aria-live="polite">
        {rendering && <span className="now-tag"><span className="dot-live" />Rendering now · {rendering.name}<span className="chip sim">Simulated</span></span>}
        <span className="kicker">Continue working</span>
        <h1 className={`home${p.name.length > 13 ? ' long' : ''}`}>{p.name}</h1>
        <div className="facts"><span className="tag">{app?.name} {app?.version}</span><span>{bytes(p.sizeBytes)}</span><span>·</span><span>Opened {ago(p.openedAt)}</span>{app?.ratePerHour && <><span>·</span><span>₹{app.ratePerHour / 100}/h</span></>}</div>
        {p.description && <p>{p.description}</p>}
        <div className="actions">
          {runningHere
            ? <Glass big chrome primary icon={Icon.window} onClick={() => launch(p.appId, p.id)}>Show {short} window</Glass>
            : <Glass big chrome primary icon={Icon.play} onClick={() => launch(p.appId, p.id)}>Open in {short}</Glass>}
          <Glass big chrome icon={Icon.info} onClick={() => go('project', p.id)}>Details</Glass>
        </div>
      </div>
      {s && <span className="live-badge"><span className="dot-live" />{s.app} running · {clock(s.startedAt)}</span>}
      {slides.length > 1 && (
        <div className="dots" role="tablist" aria-label="Choose project">
          {slides.map((x, k) => (
            <button key={x.id} role="tab" aria-selected={k === i} aria-label={x.name} className={`dotb${k === i ? ' on' : ''}`} onClick={() => setIdx(k)}>
              {k === i && <span ref={fill} className="fill" />}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
