import { useEffect, useState } from 'react';
import { api, ApiError, desktop, setToken, type Settings, type User } from '../api';
import { PolicyDisclosure } from '../PolicyDisclosure';
import { NoticeDialog, useNotice } from '../privacy';

export default function Onboarding({ onSignedIn }: { onSignedIn: (u: User, s: Settings) => void }) {
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const notice = useNotice(lang);
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState<null | { devCode?: string }>(null);
  const [sample, setSample] = useState(false);
  const [authOptions, setAuthOptions] = useState<{ google: boolean; demoEmail: boolean } | null>(null);
  const [method, setMethod] = useState<'google' | 'demo'>('google');
  const [flow, setFlow] = useState<{ authorizationUrl: string; pollToken: string; expiresIn: number } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [consents, setConsents] = useState<Record<string, boolean>>({ service: false, product_emails: false, usage_analytics: false });
  const [showNotice, setShowNotice] = useState(false);
  const [err, setErr] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<{ google: boolean; demoEmail: boolean }>('GET', '/auth/options').then(options => {
      if (!alive) return;
      setAuthOptions(options);
      if (!options.google && options.demoEmail) setMethod('demo');
    }).catch(() => { if (alive) setErr('Could not connect to the authentication service.'); });
    return () => { alive = false; };
  }, []);

  const finish = async (token: string) => {
    await setToken(token);
    try {
      const me = await api<{ user: User; settings: Settings }>('GET', '/me');
      onSignedIn(me.user, me.settings);
    } catch (error) { setToken(null); throw error; }
  };
  useEffect(() => {
    if (!flow) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await api<{ status: 'pending' | 'complete'; token?: string }>('POST', '/auth/google/poll', { pollToken: flow.pollToken });
        if (!alive) return;
        if (r.status === 'complete' && r.token) { await finish(r.token); if (alive) setFlow(null); }
        else timer = setTimeout(poll, 2000);
      } catch (e) {
        if (!alive) return;
        setFlow(null); setErr((e as ApiError).message);
      }
    };
    timer = setTimeout(poll, 1500);
    return () => { alive = false; clearTimeout(timer); };
  }, [flow]);

  const cancelFlow = () => {
    if (!flow) return;
    const pollToken = flow.pollToken;
    setFlow(null);
    api('POST', '/auth/google/cancel', { pollToken }).catch(() => {});
  };
  const openGoogle = async () => {
    if (!flow) return;
    try {
      const url = new URL(flow.authorizationUrl);
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') throw new Error('Invalid Google sign-in link');
      if (desktop) await desktop.openGoogleAuth(url.href);
      else {
        const a = document.createElement('a'); a.href = url.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
      }
    } catch { setErr('Could not open your browser. Try again or cancel this request.'); }
  };

  const submit = async () => {
    if (busy || flow) return;
    setErr(''); setBusy(true);
    try {
      if (method === 'google') {
        const result = await api<{ authorizationUrl: string; pollToken: string; expiresIn: number }>('POST', '/auth/google/start', { mode, dob: mode === 'signup' ? dob : undefined, consents, lang, sample: false });
        setFlow(result);
      } else if (mode === 'signup') {
        const r = await api<{ token: string }>('POST', '/auth/signup', { name, email, dob, consents, sample, lang });
        await finish(r.token);
      } else if (!codeSent) {
        setCodeSent(await api<{ devCode?: string }>('POST', '/auth/login', { email }));
      } else {
        const r = await api<{ token: string }>('POST', '/auth/verify', { email, code });
        await finish(r.token);
      }
    } catch (e) {
      const ae = e as ApiError;
      if (ae.code === 'underage') setBlocked(true);
      setErr(ae.message);
    } finally { setBusy(false); }
  };

  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="auth">
      <div className="auth-art">
        <div className="glow" style={{ position: 'absolute', right: 40, top: 20, width: 620, height: 620, borderRadius: '50%', background: 'radial-gradient(circle, rgba(227,38,47,.5), rgba(227,38,47,0) 65%)', filter: 'blur(30px)' }} />
        <div className="copy">
          <span className="logo" style={{ fontSize: 34 }}>reanderly<i /></span>
          <h1>Your remote GPU workspace.</h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, color: '#C4C4C4' }}>Private demo of cloud application sessions and project storage. Real GPU launch is not yet enabled.</p>
        </div>
      </div>
      <form className="auth-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <span className="kicker">{mode === 'signup' ? 'Create account' : 'Welcome back'}</span>
        <h2>{mode === 'signup' ? 'Get started with Reanderly' : 'Sign in'}</h2>
        {blocked ? (
          <div className="callout warn">Reanderly is only for people aged 18 or older, so we can’t create an account. We haven’t kept any of the details you entered.</div>
        ) : <>
          {authOptions?.google && authOptions.demoEmail && !flow && <div className="field">
            <span className="lbl">Sign-in method</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className={`chip-btn${method === 'google' ? ' on' : ''}`} disabled={busy} onClick={() => { setMethod('google'); setCodeSent(null); setErr(''); }}>Google</button>
              <button type="button" className={`chip-btn${method === 'demo' ? ' on' : ''}`} disabled={busy} onClick={() => { setMethod('demo'); setErr(''); }}>Local demo</button>
            </div>
          </div>}
          {authOptions && !authOptions.google && !authOptions.demoEmail && <div className="callout err">Google sign-in is not configured. This service does not permit simulated login.</div>}
          {method === 'demo' && mode === 'signup' && <div className="field"><label htmlFor="n">Your name</label><input id="n" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required /></div>}
          {method === 'demo' && <><div className="callout"><span className="chip sim">Simulated</span>Local demo accounts are not verified identities.</div><div className="field"><label htmlFor="e">Email</label><input id="e" className="input" type="email" autoComplete="email" value={email} readOnly={!!codeSent} onChange={(e) => setEmail(e.target.value)} required /></div></>}
          {method === 'demo' && mode === 'login' && codeSent && <>
            <div className="field"><label htmlFor="c">6-digit code from your email</label><input id="c" className="input mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required /></div>
            {codeSent.devCode && <div className="callout"><span className="chip sim">Simulated</span>Email isn’t connected yet, so here is the code: <strong className="mono">{codeSent.devCode}</strong></div>}
            <button type="button" className="textlink" onClick={() => { setCodeSent(null); setCode(''); }}>Use a different email or send a new code</button>
          </>}
          {mode === 'signup' && <>
            <div className="field">
              <label htmlFor="d">Date of birth</label>
              <input id="d" className="input" type="date" max={today} value={dob} onChange={(e) => setDob(e.target.value)} required />
              <span className="note">Only used to check you are 18 or older. We don’t store it.</span>
            </div>
            <div className="field">
              <span className="lbl">Privacy notice language</span>
              <div style={{ display: 'flex', gap: 8 }}>
                {([['en', 'English'], ['hi', 'हिन्दी']] as const).map(([l, n]) => <button type="button" key={l} className={`chip-btn${lang === l ? ' on' : ''}`} aria-pressed={lang === l} onClick={() => setLang(l)}>{n}</button>)}
              </div>
            </div>
            {notice?.purposes.map((p) => (
              <label key={p.id} className="check">
                <input type="checkbox" checked={!!consents[p.id]} onChange={(e) => setConsents({ ...consents, [p.id]: e.target.checked })} />
                <span>{p.required ? (lang === 'hi'
                  ? <>मैंने <button type="button" className="textlink red" style={{ fontSize: 14 }} onClick={() => setShowNotice(true)}>गोपनीयता सूचना</button> पढ़ ली है और अपना खाता चलाने के लिए Reanderly द्वारा मेरे डेटा के उपयोग से सहमत हूँ।</>
                  : <>I have read the <button type="button" className="textlink red" style={{ fontSize: 14 }} onClick={() => setShowNotice(true)}>privacy notice</button> and agree to Reanderly using my data to run my account.</>)
                  : <>{p.title} <em className="muted">({lang === 'hi' ? 'वैकल्पिक' : 'optional'})</em></>}<small>{p.detail}</small></span>
              </label>
            ))}
          </>}
          {method === 'demo' && mode === 'signup' && <label className="check"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /><span>Add sample projects so I can look around<small>Six example projects with previews. Remove them any time in Settings.</small></span></label>}
          {err && <div className="callout err">{err}</div>}
          {flow ? <div className="field">
            <div className="callout" role="status">Finish sign-in in your browser. This request expires after five minutes.</div>
            <button className="btn glass primary big" type="button" onClick={openGoogle}>Open Google sign-in in browser</button>
            <button className="textlink" type="button" onClick={cancelFlow}>Cancel sign-in</button>
          </div> : <button className="btn glass primary big" type="submit" disabled={busy || !authOptions || (method === 'google' ? !authOptions.google : !authOptions.demoEmail) || (mode === 'signup' && !consents.service)}>{method === 'google' ? (mode === 'signup' ? 'Create account with Google' : 'Sign in with Google') : mode === 'signup' ? 'Create demo account' : codeSent ? 'Sign in' : 'Email me a code'}</button>}
        </>}
        <button type="button" className="textlink" disabled={busy} onClick={() => { cancelFlow(); setMode(mode === 'signup' ? 'login' : 'signup'); setErr(''); setBlocked(false); setCodeSent(null); setCode(''); }}>
          {mode === 'signup' ? 'Already have an account? Sign in' : 'New to Reanderly? Create an account'}
        </button>
        <PolicyDisclosure />
        {!notice && <div className="callout err">Can’t reach the Reanderly service. Start it with <span className="mono">npm run dev</span>.</div>}
      </form>
      {showNotice && notice && <NoticeDialog notice={notice} onClose={() => setShowNotice(false)} />}
    </div>
  );
}
