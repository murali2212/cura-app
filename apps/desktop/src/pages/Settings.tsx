import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, desktop, download, setToken, type User } from '../api';
import { when } from '../format';
import { NoticeDialog, useNotice } from '../privacy';
import { PolicyDisclosure } from '../PolicyDisclosure';
import { Block, Strong, Switch, Table, useCura } from '../ui';
import { PageHead } from './common';

const SECTIONS = ['General', 'Startup & tray', 'Sessions & auto-stop', 'Stream quality', 'Cloud Drive', 'Notifications', 'Privacy & data', 'Account'] as const;
type Section = typeof SECTIONS[number];

interface ConsentView { id: string; title: string; detail: string; required: boolean; granted: boolean; at: string | null }

export default function SettingsPage() {
  const { user, settings, setSettings, toast, signOut, refresh, sel } = useCura();
  const [sec, setSec] = useState<Section>((SECTIONS as readonly string[]).includes(sel ?? '') ? (sel as Section) : 'General');
  useEffect(() => { if ((SECTIONS as readonly string[]).includes(sel ?? '')) setSec(sel as Section); }, [sel]);
  const [lang, setLang] = useState(user.lang ?? 'en');
  const set = async (k: string, v: boolean | string | number) => {
    setSettings({ ...settings, [k]: v });
    if (k === 'boot') desktop?.setStartWithWindows(!!v);
    try { setSettings(await api('PATCH', '/settings', { [k]: v })); } catch (e) { toast((e as ApiError).message, true); }
  };
  type Row = { key: string; cells: ReactNode[]; onClick?: () => void };
  const row = (label: string, sub: string, ctrl: ReactNode): Row => ({ key: label, cells: [<Strong t={label} sub={sub || undefined} />, <span className="end">{ctrl}</span>] });
  const sw = (k: string, label: string, sub = ''): Row => ({ ...row(label, sub, <Switch on={!!settings[k]} label={label} onChange={(v) => set(k, v)} />), onClick: () => set(k, !settings[k]) });
  const val = (t: string) => <span className="dim">{t}</span>;
  const always = <span className="chip grey">Always on</span>;

  const S: Partial<Record<Section, Row[]>> = {
    'General': [row('Language', 'Privacy notice and emails. The app itself is in English for now.', <select aria-label="Language" className="input sm-input" value={lang} onChange={(e) => { const l = e.target.value as 'en' | 'hi'; setLang(l); api('PATCH', '/me', { lang: l }).catch((er) => toast(er.message, true)); }}><option value="en">English</option><option value="hi">हिन्दी (Hindi)</option></select>), row('Appearance', '', val('Dark')), sw('intro', 'Opening animation', 'Plays when you open Cura yourself'), sw('sound', 'Opening sound', 'Never plays when Cura starts with Windows')],
    'Startup & tray': [sw('boot', 'Start Cura with Windows', desktop ? 'Starts quietly in the system tray' : 'Works in the desktop app'), sw('minToTray', 'Closing the window keeps Cura in the tray', 'Sessions and renders keep running'), sw('overlay', 'Floating overlay during sessions', desktop ? 'Small always-on-top timer and cost. Off by default' : 'Works in the desktop app. Off by default')],
    'Sessions & auto-stop': [row('Stop at ₹0', 'Can’t be turned off', always), sw('idleStop', 'Stop after 20 min idle', 'Idle means no mouse or keyboard on your PC'), row('Project spending limits', 'Set per project, in the project’s Setup tab', val('Per project')), row('Stop when offline', 'After 5 minutes without a connection', always), sw('warnLowCredit', 'Warn when 15 min of credit is left')],
    'Stream quality': [row('Resolution', '', val(String(settings.resolution))), row('Frame rate', '', val(String(settings.fps))), row('Quality', 'Lowers itself on a slow connection', val(String(settings.quality))), row('Region', 'Closest data centre', val(String(settings.region)))],
    'Cloud Drive': [row('Drive letter', 'How Cloud Drive shows on your PC', val(String(settings.driveLetter))), sw('connectDrive', 'Connect drive when Cura starts'), sw('offlineCopies', 'Keep offline copies of open projects', 'Uses space on your PC')],
    'Notifications': [sw('nRender', 'Render finished'), sw('nAutoStop', 'Session stopped automatically'), sw('nLowCredit', 'Low credit')]
  };

  return (
    <>
      <PageHead kicker="Settings" title="Settings" sub={`${user.name} · ${user.email}`} />
      <div className="body">
        <Block span={3}>
          <Table cols="minmax(0, 1fr)" rows={SECTIONS.map((n) => ({ key: n, cells: [<span style={{ fontWeight: sec === n ? 800 : 600, color: sec === n ? 'var(--text)' : 'var(--muted)' }}>{n}</span>], onClick: () => setSec(n), sel: sec === n }))} />
        </Block>
        {S[sec] && <Block span={9} title={sec}><Table cols="minmax(0, 1fr) 220px" rows={S[sec]!} /></Block>}
        {sec === 'Privacy & data' && <Privacy />}
        {sec === 'Account' && <Account onSignOut={signOut} onChanged={refresh} />}
      </div>
    </>
  );
}

function Privacy() {
  const { user, toast } = useCura();
  const notice = useNotice(user.lang ?? 'en');
  const [tickets, setTickets] = useState<{ id: string; ticket: string; subject: string; at: string; dueAt: string; status: 'open' | 'answered'; reply?: string }[]>([]);
  const [consents, setConsents] = useState<ConsentView[]>([]);
  const [history, setHistory] = useState<{ id: string; purpose: string; granted: boolean; at: string; via: string }[]>([]);
  const [showNotice, setShowNotice] = useState(false);
  const [nominee, setNominee] = useState({ name: user.nominee?.name ?? '', email: user.nominee?.email ?? '', relation: user.nominee?.relation ?? '' });
  const [griev, setGriev] = useState({ subject: '', body: '' });

  const load = () => api<{ current: ConsentView[]; history: typeof history }>('GET', '/privacy/consents').then((r) => { setConsents(r.current); setHistory(r.history); }).catch(() => {});
  const loadTickets = () => api<typeof tickets>('GET', '/privacy/grievances').then(setTickets).catch(() => {});
  useEffect(() => { load(); loadTickets(); }, []);

  const flip = async (c: ConsentView) => {
    if (c.required) return;
    try { await api('POST', '/privacy/consents', { purpose: c.id, granted: !c.granted }); toast(c.granted ? `Consent withdrawn: ${c.title}.` : `Consent given: ${c.title}.`); load(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const title = (id: string) => consents.find((c) => c.id === id)?.title ?? id;

  return (
    <>
      <Block span={9} title="Service policies" note="Development demo"><p className="note">Read the current Terms of Service, privacy, acceptable-use, billing and other draft policies. Final policy approval is required before public launch.</p><PolicyDisclosure signedIn /></Block>
      <Block span={9} title="Your consents" action={notice && <button className="btn sm" onClick={() => setShowNotice(true)}>Read privacy notice</button>} note={notice ? `Notice v${notice.version}` : undefined}>
        <Table cols="minmax(0, 1fr) 220px" rows={consents.map((c) => ({
          key: c.id,
          onClick: c.required ? undefined : () => flip(c),
          cells: [<Strong t={c.title} sub={<>{c.detail}{c.at ? ` Last changed ${when(c.at)}.` : ''}</>} />, <span className="end">{c.required ? <span className="chip grey" title="Needed to run your account. To withdraw it, delete your account.">Needed for Cura</span> : <Switch on={c.granted} label={c.title} onChange={() => flip(c)} />}</span>]
        }))} />
      </Block>
      <Block span={4} title="Your data">
        <ul className="bullets"><li>Download a copy of everything Cura holds about you.</li></ul>
        <button className="btn primary" onClick={() => download('/privacy/export', 'cura-my-data.json').catch((e) => toast(e.message, true))}>Download my data</button>
      </Block>
      <Block span={4} title="Nominee" note="Can act for you if you die or cannot act">
        <div className="field"><label htmlFor="nn">Name</label><input id="nn" className="input" value={nominee.name} onChange={(e) => setNominee({ ...nominee, name: e.target.value })} /></div>
        <div className="field"><label htmlFor="ne">Email</label><input id="ne" className="input" type="email" value={nominee.email} onChange={(e) => setNominee({ ...nominee, email: e.target.value })} /></div>
        <div className="field"><label htmlFor="nr">Relation</label><input id="nr" className="input" value={nominee.relation} onChange={(e) => setNominee({ ...nominee, relation: e.target.value })} /></div>
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => api('POST', '/privacy/nominee', nominee).then(() => toast('Nominee saved.')).catch((e) => toast(e.message, true))}>Save nominee</button>
      </Block>
      <Block span={4} title="Raise a grievance" note="Development ticket workflow">
        <div className="field"><label htmlFor="gs">Subject</label><input id="gs" className="input" value={griev.subject} onChange={(e) => setGriev({ ...griev, subject: e.target.value })} /></div>
        <div className="field"><label htmlFor="gb">What happened</label><textarea id="gb" className="input" value={griev.body} onChange={(e) => setGriev({ ...griev, body: e.target.value })} /></div>
        <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!griev.subject || !griev.body}
          onClick={() => api<{ message: string }>('POST', '/grievances', { email: user.email, ...griev }).then((r) => { toast(r.message); setGriev({ subject: '', body: '' }); loadTickets(); }).catch((e) => toast(e.message, true))}>Create demo grievance ticket</button>
        {notice && <span className="note">The demo records a ticket; a real grievance contact and verified response process must be configured before public use.</span>}
      </Block>
      <Block title="Your complaints" note="Tracked by ticket number">
        <Table cols="110px minmax(0, 1fr) 140px 120px" head={['Ticket', 'Subject', 'Reply due', 'Status']} empty="No complaints raised." rows={tickets.map((t) => ({ key: t.id, cells: [<span className="mono">{t.ticket}</span>, <span className="wrap">{t.subject}{t.reply && <span className="sub">Reply: {t.reply}</span>}</span>, <span className="dim">{when(t.dueAt)}</span>, <span className={`chip ${t.status === 'answered' ? 'ok' : 'grey'}`}>{t.status === 'answered' ? 'Answered' : 'Open'}</span>] }))} />
      </Block>
      <Block title="Consent history">
        <Table cols="150px minmax(0, 1fr) 120px 100px" head={['When', 'Purpose', 'Choice', 'Where']} rows={history.map((h) => ({ key: h.id, cells: [<span className="dim">{when(h.at)}</span>, title(h.purpose), <span className={`chip ${h.granted ? 'ok' : 'grey'}`}>{h.granted ? 'Given' : 'Not given'}</span>, <span className="dim">{h.via}</span>] }))} />
      </Block>
      {showNotice && notice && <NoticeDialog notice={notice} onClose={() => setShowNotice(false)} />}
    </>
  );
}

function Account({ onSignOut, onChanged }: { onSignOut: () => void; onChanged: () => Promise<void> }) {
  const { user, toast, projects } = useCura();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [sent, setSent] = useState<null | { devCode?: string }>(null);
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [del, setDel] = useState(false);
  const hasSample = projects.some((p) => p.sample);
  const saveName = async () => {
    try { await api('PATCH', '/me', { name }); toast('Name saved. Restart Cura to see it everywhere.'); await onChanged(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const sendCode = async () => {
    try { setSent(await api<{ devCode?: string }>('POST', '/me/email', { email })); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const verify = async () => {
    try { const r = await api<{ user: User }>('POST', '/me/email/verify', { email, code }); toast(`Email changed to ${r.user.email}. Restart Cura to see it everywhere.`); setSent(null); setCode(''); await onChanged(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const sample = async (what: 'add' | 'remove') => {
    try { await api('POST', '/sample/' + what, {}); await onChanged(); toast(what === 'remove' ? 'Sample projects removed.' : 'Sample projects added back.'); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const erase = async () => {
    try { await api('DELETE', '/me', { confirm }); await setToken(null); window.location.reload(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  return (
    <>
      <Block span={9} title="Account">
        <div className="field"><label htmlFor="an">Name</label><div style={{ display: 'flex', gap: 10 }}><input id="an" className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn glass primary" onClick={saveName} disabled={name.trim() === user.name}>Save name</button></div></div>
        <div className="field"><label htmlFor="ae">Email</label><div style={{ display: 'flex', gap: 10 }}><input id="ae" className="input" style={{ flex: 1 }} type="email" value={email} readOnly={!!sent} onChange={(e) => setEmail(e.target.value)} /><button className="btn glass" onClick={sendCode} disabled={!!sent || email.trim().toLowerCase() === user.email}>Send code</button></div>
          <span className="note">To change your email we send a code to the new address.</span></div>
        {sent && <>
          <div className="field"><label htmlFor="ac">Code sent to {email}</label><div style={{ display: 'flex', gap: 10 }}><input id="ac" className="input mono" style={{ flex: 1 }} maxLength={6} inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /><button className="btn glass primary" onClick={verify} disabled={code.length !== 6}>Confirm new email</button><button className="btn glass" onClick={() => { setSent(null); setCode(''); setEmail(user.email); }}>Cancel</button></div></div>
          {sent.devCode && <div className="callout"><span className="chip sim">Simulated</span>Email isn’t connected yet, so here is the code: <strong className="mono">{sent.devCode}</strong></div>}
        </>}
        <div style={{ display: 'flex', gap: 10 }}><span className="spacer" /><button className="btn glass" onClick={onSignOut}>Sign out</button></div>
      </Block>
      <Block span={9} title="Sample projects">
        <ul className="bullets"><li>{hasSample ? 'The six example projects (Ravel Apartment, Lantern Short and others) are in your account. Removing them also removes their example files and renders.' : 'Add the six example projects back to look around. This never adds credit.'}</li></ul>
        <button className="btn glass" style={{ alignSelf: 'flex-start' }} onClick={() => sample(hasSample ? 'remove' : 'add')}>{hasSample ? 'Remove sample projects' : 'Add sample projects'}</button>
      </Block>
      <Block span={12} title="Delete account">
        <ul className="bullets">
          <li>Stops any running session and deletes your projects, renders, settings and every file on Cloud Drive.</li>
          <li>Unused simulated credit is not real money. Actual refund handling has not been approved.</li>
          <li>Some records may be retained under a pseudonym. The final retention schedule and provider deletion workflow are not yet approved.</li>
        </ul>
        {!del ? <button className="btn danger" style={{ alignSelf: 'flex-start' }} onClick={() => setDel(true)}>Delete account…</button> : <>
          <div className="field"><label htmlFor="dc">Type <strong>{user.email}</strong> to confirm</label><input id="dc" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: 10 }}><button className="btn glass" onClick={() => { setDel(false); setConfirm(''); }}>Cancel</button><button className="btn danger" disabled={confirm !== user.email} onClick={erase}>Delete my account and data</button></div>
        </>}
      </Block>
    </>
  );
}
