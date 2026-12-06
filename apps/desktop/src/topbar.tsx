import { useEffect, useRef, useState } from 'react';
import { api, type Notice, type SearchHit } from './api';
import { ago } from './format';
import { Icon, useCura } from './ui';

/** Ctrl+K / "/" search over projects, versions, renders and Cloud Drive files. */
export function SearchOverlay({ onClose }: { onClose: () => void }) {
  const { go } = useCura();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (!q.trim()) { setHits([]); return; }
    const t = window.setTimeout(() => api<SearchHit[]>('GET', '/search?q=' + encodeURIComponent(q)).then((h) => { setHits(h); setI(0); }).catch(() => {}), 120);
    return () => window.clearTimeout(t);
  }, [q]);
  const pick = (h: SearchHit) => {
    onClose();
    if (h.kind === 'File' || h.kind === 'Folder') go('drive', h.kind === 'Folder' ? h.path : h.path?.split('/').slice(0, -1).join('/'));
    else if (h.kind === 'Render') go('renders');
    else if (h.projectId) go('project', h.projectId);
  };
  const icon = (k: SearchHit['kind']) => (k === 'Project' ? Icon.film : k === 'Folder' ? Icon.folder : k === 'Render' ? Icon.queue : Icon.file);
  return (
    <div className="backdrop search-bd" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Search" className="search">
        <div className="search-in">
          {Icon.search}
          <input ref={input} value={q} placeholder="Search projects, files, versions and renders" aria-label="Search"
            role="combobox" aria-expanded={hits.length > 0} aria-controls="search-list" aria-activedescendant={hits[i] ? `hit-${i}` : undefined}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(hits.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(0, i - 1)); }
              else if (e.key === 'Enter' && hits[i]) pick(hits[i]);
            }} />
          <kbd>Esc</kbd>
        </div>
        <ul id="search-list" role="listbox" className="search-list">
          {hits.map((h, k) => (
            <li key={k} id={`hit-${k}`} role="option" aria-selected={k === i} className={k === i ? 'on' : ''} onMouseEnter={() => setI(k)} onMouseDown={(e) => { e.preventDefault(); pick(h); }}>
              <span className="search-ico">{icon(h.kind)}</span>
              <span className="search-t"><strong>{h.title}</strong><small>{h.sub}</small></span>
              <span className="lbl">{h.kind}</span>
            </li>
          ))}
          {q.trim() && hits.length === 0 && <li className="search-empty">Nothing matches “{q}”.</li>}
          {!q.trim() && <li className="search-empty">Type to search. Use ↑ ↓ and Enter.</li>}
        </ul>
      </div>
    </div>
  );
}

/** Bell panel: session stops, renders, payments, low credit, privacy notices. */
export function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const { refresh } = useCura();
  const [list, setList] = useState<Notice[] | null>(null);
  useEffect(() => {
    api<Notice[]>('GET', '/notifications').then((l) => {
      setList(l);
      if (l.some((n) => !n.read)) api('POST', '/notifications/read', {}).then(() => refresh()).catch(() => {});
    }).catch(() => setList([]));
  }, []);
  useClickAway(onClose);
  return (
    <div className="pop wide" role="dialog" aria-label="Notifications">
      <div className="pop-head"><strong>Notifications</strong></div>
      {list === null ? <div className="empty">Loading…</div> : list.length === 0 ? <div className="empty">Nothing yet. You’ll see session stops, finished renders and payments here.</div> : (
        <ul className="notes">
          {list.map((n) => (
            <li key={n.id} className={n.read ? '' : 'unread'}>
              <span className={`note-dot ${n.kind}`} aria-hidden="true" />
              <span><strong>{n.title}</strong><small>{n.body}</small><em className="mono">{ago(n.at)}</em></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AccountMenu({ onClose }: { onClose: () => void }) {
  const { user, go, signOut, open } = useCura();
  useClickAway(onClose);
  const item = (icon: JSX.Element, label: string, fn: () => void) => <button role="menuitem" className="menu-item" onClick={() => { onClose(); fn(); }}>{icon}{label}</button>;
  return (
    <div className="pop" role="menu" aria-label="Account">
      <div className="pop-head"><strong>{user.name}</strong><small className="muted">{user.email}</small></div>
      {item(Icon.wallet, 'Billing & credits', () => go('billing'))}
      {item(Icon.plus, 'Add credits', () => open({ kind: 'credits' }))}
      {item(Icon.gear, 'Settings', () => go('settings'))}
      {item(Icon.shield, 'Privacy & data', () => go('settings', 'Privacy & data'))}
      <hr />
      {item(Icon.out, 'Sign out', signOut)}
    </div>
  );
}

/** Breach and inactivity notices stay on screen until read (DPDP Rules: intimate without delay). */
export function AlertBanner() {
  const { status, refresh } = useCura();
  const a = status?.alerts?.[0];
  if (!a) return null;
  return (
    <div className="alert-banner" role="alert">
      {Icon.shield}<span><strong>{a.title}.</strong> {a.body}</span>
      <span className="spacer" />
      <button className="btn glass xs" onClick={() => api('POST', '/notifications/read', { id: a.id }).then(() => refresh())}>Got it</button>
    </div>
  );
}

function useClickAway(fn: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fn(); };
    const m = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.pop-anchor')) fn(); };
    window.addEventListener('keydown', k);
    window.addEventListener('mousedown', m);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('mousedown', m); };
  }, [fn]);
}
