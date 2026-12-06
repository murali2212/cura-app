import { createContext, useContext, useEffect, type CSSProperties, type ReactNode } from 'react';
import type { App, Project, Settings, Status, User } from './api';
import { ago, coverArt } from './format';

// ---- app-wide context ------------------------------------------------------
export type Page = 'home' | 'apps' | 'projects' | 'project' | 'drive' | 'renders' | 'billing' | 'settings';
export type Dialog = null | { kind: 'credits' } | { kind: 'cover'; projectId: string } | { kind: 'newProject' } | { kind: 'newRender'; projectId?: string };

export interface Cura {
  user: User;
  settings: Settings;
  status: Status | null;
  apps: App[];
  projects: Project[];
  page: Page;
  /** Selected item for the page: a project id on 'project', an app id on 'apps'. */
  sel: string | null;
  go: (p: Page, sel?: string) => void;
  open: (d: Dialog) => void;
  launch: (appId: string, projectId?: string | null) => Promise<void>;
  stop: () => Promise<void>;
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
  up: <I size={16} d={<path d="M12 19V5M5 12l7-7 7 7" />} />
};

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
  const { go, open, apps } = useCura();
  const none = p.cover == null;
  const app = apps.find((a) => a.id === p.appId);
  const big = typeof w === 'string' || w >= 300;
  const pct = p.monthlyLimit ? Math.min(100, Math.round((p.spent / p.monthlyLimit) * 100)) : 0;
  return (
    <article tabIndex={0} aria-label={p.name} className={`card${big ? ' big' : ''}${none ? ' nocover' : ''}`} style={{ width: w, height: h, cursor: 'pointer' }}
      onClick={() => go('project', p.id)} onKeyDown={(e) => { if (e.key === 'Enter') go('project', p.id); }}>
      <div className="art" style={{ background: coverArt(p.cover) }} />
      {!none && <div className="scrim" />}
      {none && <button className="add-cover" onClick={(e) => { e.stopPropagation(); open({ kind: 'cover', projectId: p.id }); }}>{Icon.plus}Add cover</button>}
      <div className="cap" style={{ bottom: showBar ? 14 : 11 }}>
        {(none || p.showTitleOnCover) && <strong className={none ? 't-plain' : 't-cover'}>{p.name}</strong>}
        <span className="meta">{(app?.name.replace('DaVinci ', '') ?? p.appId) + ' · ' + ago(p.openedAt)}</span>
      </div>
      {showBar && <div className="bar"><div style={{ width: pct + '%' }} /></div>}
    </article>
  );
}

export function AppCard({ a, w, h, big }: { a: App; w: number; h: number; big?: boolean }) {
  const { go, status, launch } = useCura();
  const running = status?.session?.appId === a.id;
  const st = running ? 'Running' : a.status === 'available' ? 'Available' : a.status === 'coming_soon' ? 'Coming soon' : 'Planned';
  const planned = a.status === 'planned';
  const meta = a.ratePerHour ? `₹${a.ratePerHour / 100}/h · billed per minute` : st;
  return (
    <article tabIndex={0} aria-label={a.name} className="card" style={{ width: w, height: h, cursor: 'pointer' }} onClick={() => go('apps', a.id)} onKeyDown={(e) => { if (e.key === 'Enter') go('apps', a.id); }}>
      <div className="art" style={{ background: a.art, opacity: planned ? 0.32 : 1, filter: planned ? 'grayscale(1)' : undefined }} />
      <div className="scrim" />
      <span className="badge">{st}</span>
      <div className="cap" style={{ bottom: 12 }}>
        <strong style={{ fontSize: 20, lineHeight: 1, fontWeight: 900, letterSpacing: '-0.02em', color: planned ? '#BDBDBD' : undefined }}>{a.name}</strong>
        <span className="meta">{meta}</span>
        {big && a.status === 'available' && (
          <button className={`btn ${running ? 'light' : 'primary'}`} style={{ marginTop: 10, alignSelf: 'flex-start', height: 38 }}
            onClick={(e) => { e.stopPropagation(); if (!running) launch(a.id, null); }}>
            {running ? 'Running' : <>{Icon.play} Launch</>}
          </button>
        )}
      </div>
    </article>
  );
}
