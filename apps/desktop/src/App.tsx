import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, getToken, setToken, type App as CloudApp, type Project, type Settings, type Status, type User } from './api';
import { CoverDialog, CreditsDialog, NewProjectDialog, NewRenderDialog } from './dialogs';
import { clock, rupees } from './format';
import Apps from './pages/Apps';
import Billing from './pages/Billing';
import Drive from './pages/Drive';
import Home from './pages/Home';
import Onboarding from './pages/Onboarding';
import ProjectPage from './pages/Project';
import Projects from './pages/Projects';
import Renders from './pages/Renders';
import SettingsPage from './pages/Settings';
import { CuraCtx, Icon, type Cura, type Dialog, type Page } from './ui';

const NAV: [string, Page][] = [['Home', 'home'], ['Apps', 'apps'], ['Projects', 'projects'], ['Cloud Drive', 'drive'], ['Renders', 'renders']];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<Settings>({});
  const [booting, setBooting] = useState(!!getToken());
  const [status, setStatus] = useState<Status | null>(null);
  const [apps, setApps] = useState<CloudApp[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [page, setPage] = useState<Page>('home');
  const [sel, setSel] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toastMsg, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const [, tick] = useState(0);
  const lastStopRef = useRef<string | null>(null);

  const toast = useCallback((msg: string, err?: boolean) => {
    setToast({ msg, err });
    window.clearTimeout((toast as unknown as { t?: number }).t);
    (toast as unknown as { t?: number }).t = window.setTimeout(() => setToast(null), 5000);
  }, []);

  const refresh = useCallback(async () => {
    const [st, ps] = await Promise.all([api<Status>('GET', '/status'), api<Project[]>('GET', '/projects')]);
    setStatus(st);
    setProjects(ps);
    // Tell the person once when a session stopped on its own.
    const ls = st.lastStopped;
    if (ls && lastStopRef.current !== null && lastStopRef.current !== ls.id && ls.stopReason && ls.stopReason !== 'Stopped by you') toast(`Session stopped: ${ls.stopReason}. Your work on Cloud Drive is saved.`);
    lastStopRef.current = ls?.id ?? '';
  }, [toast]);

  // Sign-in restore
  useEffect(() => {
    api<CloudApp[]>('GET', '/apps').then(setApps).catch(() => {});
    if (!getToken()) return;
    api<{ user: User; settings: Settings }>('GET', '/me')
      .then((r) => { setUser(r.user); setSettings(r.settings); })
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, []);
  useEffect(() => {
    const out = () => { setUser(null); setStatus(null); };
    window.addEventListener('cura:signed-out', out);
    return () => window.removeEventListener('cura:signed-out', out);
  }, []);

  // Poll status every 3 s while signed in; tick the session clock every second.
  useEffect(() => {
    if (!user) return;
    refresh().catch(() => {});
    const a = window.setInterval(() => refresh().catch(() => {}), 3000);
    const b = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => { window.clearInterval(a); window.clearInterval(b); };
  }, [user, refresh]);

  const ctx: Cura | null = useMemo(() => user && ({
    user, settings, status, apps, projects, page, sel,
    go: (p, s) => { setPage(p); setSel(s ?? null); setDialog(null); window.scrollTo(0, 0); },
    open: setDialog,
    async launch(appId, projectId = null) {
      try {
        await api('POST', '/sessions', { appId, projectId });
        toast(`${apps.find((a) => a.id === appId)?.name} is starting on a cloud GPU. It opens in its own window.`);
        await refresh();
      } catch (e) {
        const err = e as ApiError;
        toast(err.message, true);
        if (err.code === 'low_credit') setDialog({ kind: 'credits' });
      }
    },
    async stop() {
      if (!status?.session) return;
      await api('POST', `/sessions/${status.session.id}/stop`).catch((e) => toast(e.message, true));
      await refresh();
    },
    refresh, toast, setSettings,
    signOut: () => { api('POST', '/auth/logout').catch(() => {}); setToken(null); setUser(null); setPage('home'); }
  }), [user, settings, status, apps, projects, page, sel, refresh, toast]);

  if (booting) return null;
  if (!user || !ctx) return <Onboarding onSignedIn={(u, s) => { setUser(u); setSettings(s); setPage('home'); }} />;

  const heroPage = page === 'home' || page === 'project';
  const curNav = page === 'project' ? 'projects' : page;
  const s = status?.session;

  return (
    <CuraCtx.Provider value={ctx}>
      <div className="app">
        <header className={`nav${heroPage ? ' over' : ''}`}>
          <button aria-label="Cura home" className="logo" onClick={() => ctx.go('home')}>cura<i /></button>
          <nav aria-label="Main">
            {NAV.map(([label, p]) => <button key={p} className="nav-link" aria-current={curNav === p ? 'page' : undefined} onClick={() => ctx.go(p)}>{label}</button>)}
          </nav>
          <span className="spacer" />
          <button aria-label="Search (coming soon)" title="Search (coming soon)" className="icon-btn">{Icon.search}</button>
          <button className={`pill${page === 'billing' ? ' on' : status?.lowCredit ? ' low' : ''}`} onClick={() => ctx.go('billing')} aria-label={`Credits ${rupees(status?.balance ?? 0)}, open billing`}>{rupees(status?.balance ?? 0)}</button>
          <button aria-label="Notifications (coming soon)" title="Notifications (coming soon)" className="icon-btn">{Icon.bell}</button>
          <button aria-label="Settings" className={`avatar${page === 'settings' ? ' on' : ''}`} onClick={() => ctx.go('settings')}>{user.name.slice(0, 1).toUpperCase()}</button>
        </header>

        {page === 'home' && <Home />}
        {page === 'apps' && <Apps />}
        {page === 'projects' && <Projects />}
        {page === 'project' && <ProjectPage />}
        {page === 'drive' && <Drive />}
        {page === 'renders' && <Renders />}
        {page === 'billing' && <Billing />}
        {page === 'settings' && <SettingsPage />}

        {s && (
          <div className="runbar" role="status">
            <span className="dot-live" />
            <span style={{ fontSize: 14, fontWeight: 600 }}>{s.app}{s.project ? ' · ' + s.project : ''}{s.state === 'starting' ? ' · starting…' : ''}</span>
            <span className="mono muted" style={{ fontSize: 12.5 }}>{clock(s.startedAt)} · {rupees(s.cost)} · ₹{s.ratePerHour / 100}/h{status?.lowCredit ? ' · low credit' : ''}</span>
            <span className="spacer" />
            <button className="btn primary" onClick={() => toast('The cloud app window opens on your desktop once real GPUs are connected. Right now the machine is simulated.')}>Show window</button>
            <button className="btn" onClick={ctx.stop}>Stop</button>
          </div>
        )}

        {dialog?.kind === 'credits' && <CreditsDialog onClose={() => setDialog(null)} />}
        {dialog?.kind === 'cover' && <CoverDialog projectId={dialog.projectId} onClose={() => setDialog(null)} />}
        {dialog?.kind === 'newProject' && <NewProjectDialog onClose={() => setDialog(null)} />}
        {dialog?.kind === 'newRender' && <NewRenderDialog projectId={dialog.projectId} onClose={() => setDialog(null)} />}
        {toastMsg && <div className={`toast${toastMsg.err ? ' err' : ''}`} role="alert">{toastMsg.msg}</div>}
      </div>
    </CuraCtx.Provider>
  );
}
