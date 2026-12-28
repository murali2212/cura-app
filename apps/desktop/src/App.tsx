import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, desktop, getToken, setToken, type App as CloudApp, type Project, type Settings, type Status, type User } from './api';
import { CoverDialog, CreditsDialog, LowCreditDialog, NewProjectDialog, NewRenderDialog, StoppedDialog, SwapDialog } from './dialogs';
import { clock, rupees } from './format';
import Billing from './pages/Billing';
import Drive from './pages/Drive';
import Home from './pages/Home';
import Onboarding from './pages/Onboarding';
import ProjectPage from './pages/Project';
import Projects from './pages/Projects';
import Renders from './pages/Renders';
import SettingsPage from './pages/Settings';
import { AccountMenu, AlertBanner, NotificationsPanel, SearchOverlay } from './topbar';
import { CuraCtx, Icon, type Cura, type Dialog, type Page } from './ui';

// Apps live on Home ("Your apps"), so there is no separate Apps tab.
const NAV: [string, Page][] = [['Home', 'home'], ['Projects', 'projects'], ['Cloud Drive', 'drive'], ['Renders', 'renders']];
const MIN_LAUNCH_MINUTES = 15;

/** Seconds since the person last touched this window. Used only outside Electron. */
let lastInput = Date.now();
for (const ev of ['mousemove', 'keydown', 'mousedown', 'wheel']) window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true });

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<Settings>({});
  const [booting, setBooting] = useState(!!getToken());
  const [reconnecting, setReconnecting] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [apps, setApps] = useState<CloudApp[]>([]);
  const [health, setHealth] = useState<{gpu:string;gpuSimulated:boolean;launchAvailable:boolean;launchBlockReason:string|null;storage:string;payments:string;rendersAvailable:boolean} | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [page, setPage] = useState<Page>('home');
  const [sel, setSel] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [panel, setPanel] = useState<null | 'bell' | 'account'>(null);
  const [toastMsg, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const [, tick] = useState(0);
  const [navP, setNavP] = useState(0); // 0 at the top of the page, 1 after 120px of scroll
  useEffect(() => {
    let raf = 0;
    const f = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; setNavP(Math.min(1, Math.max(0, window.scrollY / 120))); });
    };
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => { window.removeEventListener('scroll', f); if (raf) cancelAnimationFrame(raf); };
  }, []);
  const lastStopRef = useRef<string | null>(null);
  const toastTimer = useRef<number>();

  const toast = useCallback((msg: string, err?: boolean) => {
    setToast({ msg, err });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  const refresh = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    const [st, ps] = await Promise.all([api<Status>('GET', '/status'), api<Project[]>('GET', '/projects')]);
    if (getToken() !== token) return;
    setStatus(st);
    setProjects(ps);
    // Explain once, in a dialog, when a session stopped on its own.
    const ls = st.lastStopped;
    if (ls && lastStopRef.current !== null && lastStopRef.current !== ls.id && ls.stopReason && ls.stopReason !== 'Stopped by you') setDialog({ kind: 'stopped', session: ls });
    lastStopRef.current = ls?.id ?? '';
    // Heartbeat: tells the server Cura is still connected and how long the person has been idle.
    if (st.session && st.session.state !== 'stopped') {
      const idle = desktop ? await desktop.idleSeconds().catch(() => 0) : Math.floor((Date.now() - lastInput) / 1000);
      if (getToken() === token) api('POST', `/sessions/${st.session.id}/heartbeat`, { idleSeconds: idle }).catch(() => {});
    }
  }, []);

  // Restore an existing session once the local API is reachable.
  useEffect(() => {
    const loadCatalog = () => {
      api<CloudApp[]>('GET', '/apps').then(setApps).catch(() => {});
      api<NonNullable<typeof health>>('GET', '/health').then(setHealth).catch(() => {});
    };
    const token = getToken();
    if (!token) {
      loadCatalog();
      return;
    }
    let active = true;
    let retry: number | undefined;
    const restore = async () => {
      try {
        const result = await api<{ user: User; settings: Settings }>('GET', '/me', undefined, AbortSignal.timeout(10_000));
        if (!active || getToken() !== token) return;
        setUser(result.user);
        setSettings(result.settings);
        setBooting(false);
        loadCatalog();
      } catch (error) {
        if (!active) return;
        if ((error as ApiError).status === 401) {
          setBooting(false);
          loadCatalog();
          return;
        }
        setReconnecting(true);
        retry = window.setTimeout(restore, 3000);
      }
    };
    void restore();
    return () => {
      active = false;
      window.clearTimeout(retry);
    };
  }, []);
  const clearAccount = useCallback(() => {
    setUser(null);
    setStatus(null);
    setProjects([]);
    setSettings({});
    setSel(null);
    setDialog(null);
    setPanel(null);
    setPage('home');
    lastStopRef.current = null;
  }, []);
  useEffect(() => {
    window.addEventListener('cura:signed-out', clearAccount);
    return () => window.removeEventListener('cura:signed-out', clearAccount);
  }, [clearAccount]);

  // Poll status every 3 s while signed in; tick the session clock every second.
  useEffect(() => {
    if (!user) return;
    refresh().catch(() => {});
    const a = window.setInterval(() => refresh().catch(() => {}), 3000);
    const b = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => { window.clearInterval(a); window.clearInterval(b); };
  }, [user, refresh]);

  // Search: Ctrl+K or / (when not typing).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setPanel(null); setDialog({ kind: 'search' }); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // Keep the tray (and the optional overlay) in step with the running session.
  const s = status?.session;
  useEffect(() => {
    desktop?.sessionUpdate(s ? { app: s.app ?? s.appId, project: s.project ?? null, startedAt: s.startedAt, cost: s.cost, ratePerHour: s.ratePerHour } : null);
  }, [s?.id, s?.cost, s?.state]);
  useEffect(() => { desktop?.setOverlay(!!settings.overlay); }, [settings.overlay]);
  useEffect(() => { if (settings.boot !== undefined) desktop?.setStartWithWindows(!!settings.boot); }, [settings.boot]);

  const pendingRun = useRef<{ token: string; appId: string; projectId: string | null; requestId: string }>();
  const launching = useRef(false);
  const start = useCallback(async (appId: string, projectId: string | null) => {
    const token = getToken();
    if (!token || launching.current) return;
    const previous = pendingRun.current;
    const request = previous?.token === token && previous.appId === appId && previous.projectId === projectId
      ? previous : { token, appId, projectId, requestId: crypto.randomUUID() };
    pendingRun.current = request;
    launching.current = true;
    try {
      await api('POST', '/sessions', { appId, projectId, requestId: request.requestId });
      pendingRun.current = undefined;
      if (getToken() !== token) return;
      toast(`${apps.find((a) => a.id === appId)?.name ?? appId}: simulated session only. No live GPU or app window was started.`);
      await refresh();
    } catch (e) {
      const err = e as ApiError;
      if (err.status > 0 && err.status < 500) pendingRun.current = undefined;
      if (getToken() !== token) return;
      if (err.code === 'low_credit') setDialog({ kind: 'lowCredit', appId });
      else toast(err.message, true);
    } finally {
      launching.current = false;
    }
  }, [apps, refresh, toast]);

  const ctx: Cura | null = useMemo(() => {
    if (!user) return null;
    const appName = (id: string) => apps.find((a) => a.id === id)?.name ?? id;
    const c: Cura = {
      user, settings, status, apps, projects, page, sel,
      go: (p, s2) => { setPage(p); setSel(s2 ?? null); setDialog(null); setPanel(null); window.scrollTo(0, 0); },
      open: setDialog,
      async launch(appId, projectId = null) {
        const a = apps.find((x) => x.id === appId);
        if (health?.launchAvailable === false) return toast(health.launchBlockReason || 'Live app launch is not yet verified.', true);
        if (!a || a.status !== 'available') return toast('This application is not yet available.', true);
        const cur = status?.session;
        if (cur) {
          if (cur.appId === appId && (projectId === null || cur.projectId === projectId)) return c.showWindow();
          return setDialog({ kind: 'swap', appId, projectId }); // one app at a time
        }
        if (a?.ratePerHour && (status?.balance ?? 0) < (a.ratePerHour * MIN_LAUNCH_MINUTES) / 60) return setDialog({ kind: 'lowCredit', appId });
        await start(appId, projectId);
      },
      async stop() {
        if (!status?.session) return;
        await api('POST', `/sessions/${status.session.id}/stop`).catch((e) => toast(e.message, true));
        await refresh();
      },
      showWindow: () => toast(status?.session?.simulated !== false ? 'Simulated session. No remote application window exists yet.' : 'Remote streaming is not yet configured.', true),
      notifyMe: (appId) => {
        const k = 'cura.notify.' + appId;
        localStorage.setItem(k, '1');
        toast(`We’ll tell you here when ${appName(appId)} is available.`);
      },
      refresh, toast, setSettings,
      signOut: () => { api('POST', '/auth/logout').catch(() => {}); setToken(null); clearAccount(); }
    };
    return c;
  }, [user, settings, status, apps, projects, page, sel, refresh, toast, start, health, clearAccount]);

  // Tray menu "Stop session".
  const stopRef = useRef(ctx?.stop);
  stopRef.current = ctx?.stop;
  useEffect(() => desktop?.onStopRequest(() => stopRef.current?.()), []);

  if (booting) return reconnecting ? (
    <div className="body"><p role="status">Waiting for the Reanderly service to reconnect.</p></div>
  ) : null;
  if (!user || !ctx) return <Onboarding onSignedIn={(u, st) => { setUser(u); setSettings(st); setPage('home'); }} />;

  const heroPage = page === 'home' || page === 'project';
  const curNav = page === 'project' ? 'projects' : page;
  const rateOf = (appId?: string) => apps.find((a) => a.id === appId)?.ratePerHour ?? 0;
  const lowLeft = s && status ? Math.floor(status.balance / (s.ratePerHour / 60)) : null;

  return (
    <CuraCtx.Provider value={ctx}>
      <div className="app">
        <header className="nav" style={{ ['--nav-solid' as string]: heroPage ? navP : 1 }}>
          <button aria-label="Reanderly home" className="logo" onClick={() => ctx.go('home')}>reanderly<i /></button>
          <nav aria-label="Main">
            {NAV.map(([label, p]) => <button key={p} className="nav-link" aria-current={curNav === p ? 'page' : undefined} onClick={() => ctx.go(p)}>{label}</button>)}
          </nav>
          <span className="spacer" />
          <button aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)" className="icon-btn" onClick={() => { setPanel(null); setDialog({ kind: 'search' }); }}>{Icon.search}</button>
          <button className={`pill${page === 'billing' ? ' on' : status?.lowCredit ? ' low' : ''}`} onClick={() => ctx.go('billing')} aria-label={`Credits ${rupees(status?.balance ?? 0)}, open billing`}>{rupees(status?.balance ?? 0)}</button>
          <span className="pop-anchor">
            <button aria-label={`Notifications${status?.unread ? `, ${status.unread} unread` : ''}`} aria-expanded={panel === 'bell'} className="icon-btn" onClick={() => setPanel(panel === 'bell' ? null : 'bell')}>
              {Icon.bell}{!!status?.unread && <span className="badge-dot" aria-hidden="true">{status.unread > 9 ? '9+' : status.unread}</span>}
            </button>
            {panel === 'bell' && <NotificationsPanel onClose={() => setPanel(null)} />}
          </span>
          <span className="pop-anchor">
            <button aria-label="Account menu" aria-expanded={panel === 'account'} className={`avatar${page === 'settings' || page === 'billing' ? ' on' : ''}`} onClick={() => setPanel(panel === 'account' ? null : 'account')}>{user.name.slice(0, 1).toUpperCase()}</button>
            {panel === 'account' && <AccountMenu onClose={() => setPanel(null)} />}
          </span>
        </header>

        <AlertBanner />
        {health && <div role="status" style={{position:'relative',zIndex:1,margin:'76px auto 0',padding:'8px 18px',maxWidth:1200,fontSize:13,color:'var(--text)',background:'rgba(0,0,0,.65)',borderRadius:8}}>
          {health.gpuSimulated ? 'Demo — GPU sessions and renders are simulated.' : 'IBEE pilot — live GPU launch is blocked until streaming and cleanup are verified.'}
          {' · Storage: ' + (health.storage === 'local' ? 'local disk' : health.storage) + ' · Payments: ' + (health.payments === 'cashfree_sandbox' ? 'sandbox' : health.payments)}
        </div>}

        {page === 'home' && <Home />}
        {page === 'projects' && <Projects />}
        {page === 'project' && <ProjectPage />}
        {page === 'drive' && <Drive />}
        {page === 'renders' && <Renders />}
        {page === 'billing' && <Billing />}
        {page === 'settings' && <SettingsPage />}

        {s && (
          <div className={`runbar${lowLeft !== null && lowLeft <= MIN_LAUNCH_MINUTES ? ' warn' : ''}`} role="status">
            <span className="dot-live" />
            <span style={{ fontSize: 14, fontWeight: 600 }}>{s.app}{s.project ? ' · ' + s.project : ''}{s.state === 'starting' ? ' · starting…' : s.state === 'cleanup_pending' ? ' · cleanup pending' : s.state === 'stopping' ? ' · stopping…' : s.simulated !== false ? ' · simulated' : ''}</span>
            <span className="mono muted" style={{ fontSize: 12.5 }}>{clock(s.startedAt)} · {rupees(s.cost)} · ₹{s.ratePerHour / 100}/h</span>
            {lowLeft !== null && lowLeft <= MIN_LAUNCH_MINUTES && <span className="runbar-warn">About {lowLeft} min of credit left. The session stops at ₹0; save files first.</span>}
            <span className="spacer" />
            {lowLeft !== null && lowLeft <= MIN_LAUNCH_MINUTES && <button className="btn glass primary sm" onClick={() => setDialog({ kind: 'credits' })}>Add credits</button>}
            <button className="btn glass sm" onClick={ctx.showWindow} disabled={s.state !== 'running'}>{Icon.window}Show window</button>
            <button className="btn glass sm" onClick={ctx.stop}>{Icon.stop}Stop</button>
          </div>
        )}

        {dialog?.kind === 'credits' && <CreditsDialog onClose={() => setDialog(null)} />}
        {dialog?.kind === 'cover' && <CoverDialog projectId={dialog.projectId} onClose={() => setDialog(null)} />}
        {dialog?.kind === 'newProject' && <NewProjectDialog onClose={() => setDialog(null)} />}
        {dialog?.kind === 'newRender' && <NewRenderDialog projectId={dialog.projectId} onClose={() => setDialog(null)} />}
        {dialog?.kind === 'lowCredit' && <LowCreditDialog appId={dialog.appId} onClose={() => setDialog(null)} />}
        {dialog?.kind === 'swap' && s && <SwapDialog from={s.app ?? s.appId} to={apps.find((a) => a.id === dialog.appId)?.name ?? dialog.appId}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const d = dialog;
            setDialog(null);
            try { await api('POST', `/sessions/${s.id}/stop`); } catch (error) { toast((error as Error).message, true); await refresh(); return; }
            lastStopRef.current = s.id; // stopped by the person: no "stopped" dialog
            const bal = (await api<Status>('GET', '/status')).balance;
            if (bal < (rateOf(d.appId) * MIN_LAUNCH_MINUTES) / 60) { await refresh(); return setDialog({ kind: 'lowCredit', appId: d.appId }); }
            await start(d.appId, d.projectId);
          }} />}
        {dialog?.kind === 'stopped' && <StoppedDialog session={dialog.session} onClose={() => setDialog(null)} />}
        {dialog?.kind === 'search' && <SearchOverlay onClose={() => setDialog(null)} />}
        {toastMsg && <div className={`toast${toastMsg.err ? ' err' : ''}`} role="alert">{toastMsg.msg}</div>}
      </div>
    </CuraCtx.Provider>
  );
}
