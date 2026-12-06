import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, download, setToken } from '../api';
import { when } from '../format';
import { NoticeDialog, useNotice } from '../privacy';
import { Block, Strong, Switch, Table, useCura } from '../ui';
import { PageHead } from './common';

const SECTIONS = ['General', 'Startup & tray', 'Sessions & auto-stop', 'Stream quality', 'Cloud Drive', 'Notifications', 'Privacy & data', 'Account'] as const;
type Section = typeof SECTIONS[number];

interface ConsentView { id: string; title: string; detail: string; required: boolean; granted: boolean; at: string | null }

export default function SettingsPage() {
  const { user, settings, setSettings, toast, signOut, refresh } = useCura();
  const [sec, setSec] = useState<Section>('General');
  const set = async (k: string, v: boolean | string | number) => {
    setSettings({ ...settings, [k]: v });
    try { setSettings(await api('PATCH', '/settings', { [k]: v })); } catch (e) { toast((e as ApiError).message, true); }
  };
  type Row = { key: string; cells: ReactNode[]; onClick?: () => void };
  const row = (label: string, sub: string, ctrl: ReactNode): Row => ({ key: label, cells: [<Strong t={label} sub={sub || undefined} />, <span className="end">{ctrl}</span>] });
  const sw = (k: string, label: string, sub = ''): Row => ({ ...row(label, sub, <Switch on={!!settings[k]} label={label} onChange={(v) => set(k, v)} />), onClick: () => set(k, !settings[k]) });
  const val = (t: string) => <span className="dim">{t}</span>;
  const always = <span className="chip grey">Always on</span>;

  const S: Partial<Record<Section, Row[]>> = {
    'General': [row('Language', '', val('English')), row('Appearance', '', val('Dark')), sw('intro', 'Opening animation', 'Plays when you open Cura yourself'), sw('sound', 'Opening sound', 'Never plays when Cura starts with Windows')],
    'Startup & tray': [sw('boot', 'Start Cura with Windows', 'Starts quietly in the system tray'), sw('minToTray', 'Closing the window keeps Cura in the tray', 'Sessions and renders keep running'), sw('overlay', 'Floating overlay during sessions', 'Small always-on-top timer and cost. Off by default')],
    'Sessions & auto-stop': [row('Stop at ₹0', 'Can’t be turned off', always), sw('idleStop', 'Stop after 20 min idle', 'You get a warning 2 minutes before'), row('Project spending limits', 'Set per project, in the project’s Setup tab', val('Per project')), row('Stop when offline', 'After 5 minutes without a connection', always), sw('warnLowCredit', 'Warn when 15 min of credit is left')],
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
  const notice = useNotice();
  const [consents, setConsents] = useState<ConsentView[]>([]);
  const [history, setHistory] = useState<{ id: string; purpose: string; granted: boolean; at: string; via: string }[]>([]);
  const [showNotice, setShowNotice] = useState(false);
  const [nominee, setNominee] = useState({ name: user.nominee?.name ?? '', email: user.nominee?.email ?? '', relation: user.nominee?.relation ?? '' });
  const [griev, setGriev] = useState({ subject: '', body: '' });

  const load = () => api<{ current: ConsentView[]; history: typeof history }>('GET', '/privacy/consents').then((r) => { setConsents(r.current); setHistory(r.history); }).catch(() => {});
  useEffect(() => { load(); }, []);

  const flip = async (c: ConsentView) => {
    if (c.required) return;
    try { await api('POST', '/privacy/consents', { purpose: c.id, granted: !c.granted }); toast(c.granted ? `Consent withdrawn: ${c.title}.` : `Consent given: ${c.title}.`); load(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const title = (id: string) => consents.find((c) => c.id === id)?.title ?? id;

  return (
    <>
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
      <Block span={4} title="Raise a grievance" note={notice ? `Reply within ${notice.grievanceOfficer.responseDays} days` : undefined}>
        <div className="field"><label htmlFor="gs">Subject</label><input id="gs" className="input" value={griev.subject} onChange={(e) => setGriev({ ...griev, subject: e.target.value })} /></div>
        <div className="field"><label htmlFor="gb">What happened</label><textarea id="gb" className="input" value={griev.body} onChange={(e) => setGriev({ ...griev, body: e.target.value })} /></div>
        <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!griev.subject || !griev.body}
          onClick={() => api<{ message: string }>('POST', '/grievances', { email: user.email, ...griev }).then((r) => { toast(r.message); setGriev({ subject: '', body: '' }); }).catch((e) => toast(e.message, true))}>Send to Grievance Officer</button>
        {notice && <span className="note">{notice.grievanceOfficer.name} · {notice.grievanceOfficer.email}. If unresolved, you can complain to the Data Protection Board of India.</span>}
      </Block>
      <Block title="Consent history">
        <Table cols="150px minmax(0, 1fr) 120px 100px" head={['When', 'Purpose', 'Choice', 'Where']} rows={history.map((h) => ({ key: h.id, cells: [<span className="dim">{when(h.at)}</span>, title(h.purpose), <span className={`chip ${h.granted ? 'ok' : 'grey'}`}>{h.granted ? 'Given' : 'Not given'}</span>, <span className="dim">{h.via}</span>] }))} />
      </Block>
      {showNotice && notice && <NoticeDialog notice={notice} onClose={() => setShowNotice(false)} />}
    </>
  );
}

function Account({ onSignOut, onChanged }: { onSignOut: () => void; onChanged: () => Promise<void> }) {
  const { user, toast } = useCura();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [confirm, setConfirm] = useState('');
  const [del, setDel] = useState(false);
  const save = async () => {
    try { await api('PATCH', '/me', { name, email }); toast('Saved. Restart Cura to see your new name everywhere.'); await onChanged(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  const erase = async () => {
    try { await api('DELETE', '/me', { confirm }); setToken(null); window.location.reload(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  return (
    <>
      <Block span={9} title="Account">
        <div className="field"><label htmlFor="an">Name</label><input id="an" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="ae">Email</label><input id="ae" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 10 }}><button className="btn primary" onClick={save}>Save changes</button><span className="spacer" /><button className="btn" onClick={onSignOut}>Sign out</button></div>
      </Block>
      <Block span={12} title="Delete account">
        <ul className="bullets">
          <li>Stops any running session and deletes your projects, renders, settings and every file on Cloud Drive.</li>
          <li>Unused credit is lost while payments are simulated. With real payments, a refund process will apply.</li>
          <li>Payment records are kept for tax law with your name and email removed.</li>
        </ul>
        {!del ? <button className="btn danger" style={{ alignSelf: 'flex-start' }} onClick={() => setDel(true)}>Delete account…</button> : <>
          <div className="field"><label htmlFor="dc">Type <strong>{user.email}</strong> to confirm</label><input id="dc" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: 10 }}><button className="btn" onClick={() => { setDel(false); setConfirm(''); }}>Cancel</button><button className="btn danger" disabled={confirm !== user.email} onClick={erase}>Delete my account and data</button></div>
        </>}
      </Block>
    </>
  );
}
