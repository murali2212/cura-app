import { createContext, useContext, useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import type { App, Project, Session, Settings, Status, User } from './api';
import { ago, coverArt, preview } from './format';

// ---- app-wide context ------------------------------------------------------
export type Page = 'home' | 'projects' | 'project' | 'drive' | 'renders' | 'billing' | 'settings';
export type Dialog = null
  | { kind: 'credits' } | { kind: 'cover'; projectId: string } | { kind: 'newProject' } | { kind: 'newRender'; projectId?: string }
  | { kind: 'lowCredit'; appId: string } | { kind: 'swap'; appId: string; projectId: string | null }
  | { kind: 'stopped'; session: Session } | { kind: 'search' };

export interface Cura {
  user: User;
  settings: Settings;
  status: Status | null;
  apps: App[];
  projects: Project[];
  page: Page;
  /** Selected item for the page: a project id on 'project', a folder on 'drive', a section on 'settings'. */
  sel: string | null;
  go: (p: Page, sel?: string) => void;
  open: (d: Dialog) => void;
  launch: (appId: string, projectId?: string | null) => Promise<void>;
  stop: () => Promise<void>;
  /** Bring the running app's own window to the front. */
  showWindow: () => void;
  notifyMe: (appId: string) => void;
  refresh: () => Promise<void>;
  toast: (msg: string, err?: boolean) => void;
  setSettings: (s: Settings) => void;
  signOut: () => void;
}
export const CuraCtx = createContext<Cura>(null as unknown as Cura);
export const useCura = () => useContext(CuraCtx);

// ---- icons (inline stroke SVG) --------------------------------------------
const I = ({ d, fill, size = 17 }: { d: ReactNode; fill?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
export const Icon = {
  search: <I d={<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>} />,
  bell: <I d={<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />} />,
  play: <I fill size={15} d={<path d="M7 4l13 8-13 8z" />} />,
  close: <I size={16} d={<path d="M6 6l12 12M18 6L6 18" />} />,
  plus: <I size={14} d={<path d="M12 5v14M5 12h14" />} />,
  queue: <I size={18} d={<path d="M4 7h16M4 12h16M4 17h10M19 15v6M16 18h6" />} />,
  more: <I fill size={18} d={<><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></>} />,
  folder: <I size={16} d={<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />} />,
  up: <I size={16} d={<path d="M12 19V5M5 12l7-7 7 7" />} />,
  image: <I size={17} d={<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></>} />,
  info: <I size={17} d={<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.5" /></>} />,
  window: <I size={16} d={<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18" /></>} />,
  stop: <I fill size={13} d={<rect x="5" y="5" width="14" height="14" rx="2" />} />,
  gear: <I size={16} d={<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>} />,
  shield: <I size={16} d={<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />} />,
  wallet: <I size={16} d={<><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M16 13h2M3 10h18" /></>} />,
  out: <I size={16} d={<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H4" />} />,
  file: <I size={16} d={<><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5" /></>} />,
  film: <I size={16} d={<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" /></>} />
};

/**
 * Glass button. `chrome` adds the moving silver rim, the light that follows
 * the cursor and the icon in a counter-rotating chrome ring (Home hero only).
 */
export function Glass(props: { chrome?: boolean; primary?: boolean; icon?: ReactNode; big?: boolean; label?: string; disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const move = (e: MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    ref.current!.style.setProperty('--mx', `${e.clientX - r.left}px`);
    ref.current!.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return (
    <button ref={ref} aria-label={props.label} disabled={props.disabled} onClick={props.onClick} onMouseMove={props.chrome ? move : undefined}
      className={`btn glass${props.big ? ' big' : ''}${props.primary ? ' primary' : ''}${props.chrome ? ' chrome' : ''}${props.icon ? ' has-icon' : ''}`}>
      {props.icon && (props.chrome ? <span className="ring" aria-hidden="true"><span className="ico">{props.icon}</span></span> : props.icon)}
      <span>{props.children}</span>
    </button>
  );
}

/** A project's preview: looping muted video, or a still with a slow zoom. Falls back to its cover. */
export function Media({ p, active = true, cover = true }: { p: Project; active?: boolean; cover?: boolean }) {
  const pv = preview(p.preview);
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = v.current;
    if (!el) return;
    if (active) el.play().catch(() => {}); else el.pause();
  }, [active, pv?.video]);
  if (pv?.video) return <video ref={v} className="media" src={pv.video} poster={pv.poster} muted loop playsInline autoPlay={active} preload="metadata" aria-hidden="true" />;
  if (pv?.image) return <div className="media still" style={{ backgroundImage: `url(${pv.image})` }} aria-hidden="true" />;
  return cover ? <div className="media" style={{ background: coverArt(p.cover) }} aria-hidden="true" /> : null;
}

// ---- building blocks -------------------------------------------------------
export function Block(props: { span?: number; title?: string; note?: string; link?: string; onLink?: () => void; action?: ReactNode; bare?: boolean; children: ReactNode }) {
  const { span = 12, title, note, link, onLink, action, bare, children } = props;
  return (
    <section className={`block s${span}${bare ? ' bare' : ''}`}>
      {(title || action || link) && (
        <div className="block-head">
          {title && <h2>{title}</h2>}
          {note && <span className="note">{note}</span>}
          {link && <button className="textlink" onClick={onLink}>{link}</button>}
          <span className="spacer" />
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Table(props: { cols: string; head?: string[]; rows: { key: string; cells: ReactNode[]; onClick?: () => void; sel?: boolean }[]; empty?: ReactNode }) {
  const style: CSSProperties = { gridTemplateColumns: props.cols };
  return (
    <div className="table" role="table">
      {props.head && <div className="thead" style={style} role="row">{props.head.map((h, i) => <span key={i} role="columnheader">{h}</span>)}</div>}
      {props.rows.length === 0 && props.empty && <div className="empty">{props.empty}</div>}
      {props.rows.map((r) => (
        <div key={r.key} role="row" className={`tr${r.onClick ? ' click' : ''}${r.sel ? ' sel' : ''}`} style={style} onClick={r.onClick}>
          {r.cells.map((c, i) => <span key={i} role="cell">{c}</span>)}
        </div>
      ))}
    </div>
  );
}

export const Tiles = ({ cols = 2, items }: { cols?: number; items: { l: string; v: string; sub?: string; size?: number; color?: string }[] }) => (
  <div className="tiles" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
    {items.map((t) => (
      <div className="tile" key={t.l}>
        <div className="lbl">{t.l}</div>
        <div className="v" style={{ fontSize: t.size, color: t.color }}>{t.v}</div>
        {t.sub && <div className="sub">{t.sub}</div>}
      </div>
    ))}
  </div>
);

export const Switch = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button role="switch" aria-checked={on} aria-label={label} className="switch" onClick={(e) => { e.stopPropagation(); onChange(!on); }} />
);

export const PBar = ({ pct, live }: { pct: number; live?: boolean }) => (
  <div className={`pbar${live ? ' live' : ''}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: pct + '%' }} /></div>
);

export const Strong = ({ t, sub }: { t: ReactNode; sub?: ReactNode }) => <span className="strong">{t}{sub && <span className="sub">{sub}</span>}</span>;

export function Modal(props: { label: string; kicker: string; title: string; onClose: () => void; narrow?: boolean; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') props.onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [props.onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={props.label} className={`dialog${props.narrow ? ' narrow' : ''}`}>
        <div className="dialog-head">
          <div><span className="kicker">{props.kicker}</span><h2>{props.title}</h2></div>
          <span className="spacer" />
          <button aria-label="Close" className="round sm" onClick={props.onClose}>{Icon.close}</button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

// ---- cards -----------------------------------------------------------------
export function ProjectCard({ p, w, h, showBar = true }: { p: Project; w: number | string; h: number; showBar?: boolean }) {
  const { go, apps } = useCura();
  const hasMedia = !!p.preview || p.cover != null;
  const app = apps.find((a) => a.id === p.appId);
  const big = typeof w === 'string' || w >= 300;
  const pct = p.monthlyLimit ? Math.min(100, Math.round((p.spent / p.monthlyLimit) * 100)) : 0;
  return (
    <article tabIndex={0} aria-label={p.name} className={`card${big ? ' big' : ''}${hasMedia ? '' : ' nocover'}`} style={{ width: w, height: h, cursor: 'pointer' }}
      onClick={() => go('project', p.id)} onKeyDown={(e) => { if (e.key === 'Enter') go('project', p.id); }}>
      {hasMedia && <Media p={p} />}
      {hasMedia && <div className="scrim" />}
      <div className="cap" style={{ bottom: showBar ? 14 : 11 }}>
        {(!hasMedia || p.showTitleOnCover) && <strong className={hasMedia ? 't-cover' : 't-plain'}>{p.name}</strong>}
        <span className="meta">{(app?.name.replace('DaVinci ', '') ?? p.appId) + ' · ' + ago(p.openedAt)}</span>
      </div>
      {showBar && <div className="bar"><div style={{ width: pct + '%' }} /></div>}
    </article>
  );
}

export function AppCard({ a, w, h }: { a: App; w: number; h: number }) {
  const { status, launch, showWindow, notifyMe } = useCura();
  const running = status?.session?.appId === a.id;
  const planned = a.status === 'planned';
  const st = running ? 'Running' : a.status === 'available' ? 'Available' : a.status === 'coming_soon' ? 'Coming soon' : 'Planned';
  const meta = a.ratePerHour ? `₹${a.ratePerHour / 100}/h · per minute` : st;
  return (
    <article aria-label={a.name} className="card app" style={{ width: w, height: h }}>
      <div className="art" style={{ background: a.art, opacity: planned ? 0.32 : 1, filter: planned ? 'grayscale(1)' : undefined }} />
      <div className="scrim" />
      <span className="badge">{running && <span className="dot-live" />}{st}</span>
      <div className="cap" style={{ bottom: 12 }}>
        <strong style={{ fontSize: 20, lineHeight: 1, fontWeight: 900, letterSpacing: '-0.02em', color: planned ? '#BDBDBD' : undefined }}>{a.name}</strong>
        <span className="meta">{meta}</span>
        <span style={{ marginTop: 10 }}>
          {running ? <button className="btn glass xs" onClick={showWindow}>{Icon.window}Show window</button>
            : a.status === 'available' ? <button className="btn glass xs primary" onClick={() => launch(a.id, null)}>{Icon.play}Launch</button>
            : a.status === 'coming_soon' ? <button className="btn glass xs" onClick={() => notifyMe(a.id)}>{Icon.bell}Notify me</button>
            : <button className="btn glass xs" disabled>Planned</button>}
        </span>
      </div>
    </article>
  );
}
