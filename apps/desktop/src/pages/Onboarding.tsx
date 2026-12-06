import { useState } from 'react';
import { api, ApiError, setToken, type Settings, type User } from '../api';
import { NoticeDialog, useNotice } from '../privacy';

export default function Onboarding({ onSignedIn }: { onSignedIn: (u: User, s: Settings) => void }) {
  const notice = useNotice();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [consents, setConsents] = useState<Record<string, boolean>>({ service: false, product_emails: false, usage_analytics: false });
  const [showNotice, setShowNotice] = useState(false);
  const [err, setErr] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  const finish = async (token: string) => {
    setToken(token);
    const me = await api<{ user: User; settings: Settings }>('GET', '/me');
    onSignedIn(me.user, me.settings);
  };
  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      if (mode === 'signup') {
        const r = await api<{ token: string }>('POST', '/auth/signup', { name, email, dob, consents });
        await finish(r.token);
      } else {
        const r = await api<{ token: string }>('POST', '/auth/login', { email });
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
          <span className="logo" style={{ fontSize: 34 }}>cura<i /></span>
          <h1>Blender and Resolve on a cloud GPU.</h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, color: '#C4C4C4' }}>Prepaid in ₹, billed per minute. Your files live on Cloud Drive and show up as a drive on your PC.</p>
        </div>
      </div>
      <form className="auth-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <span className="kicker">{mode === 'signup' ? 'Create account' : 'Welcome back'}</span>
        <h2>{mode === 'signup' ? 'Get started with Cura' : 'Sign in'}</h2>
        {blocked ? (
          <div className="callout warn">Cura is only for people aged 18 or older, so we can’t create an account. We haven’t kept any of the details you entered.</div>
        ) : <>
          {mode === 'signup' && <div className="field"><label htmlFor="n">Your name</label><input id="n" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required /></div>}
          <div className="field"><label htmlFor="e">Email</label><input id="e" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          {mode === 'signup' && <>
            <div className="field">
              <label htmlFor="d">Date of birth</label>
              <input id="d" className="input" type="date" max={today} value={dob} onChange={(e) => setDob(e.target.value)} required />
              <span className="note">Only used to check you are 18 or older. We don’t store it.</span>
            </div>
            {notice?.purposes.map((p) => (
              <label key={p.id} className="check">
                <input type="checkbox" checked={!!consents[p.id]} onChange={(e) => setConsents({ ...consents, [p.id]: e.target.checked })} />
                <span>{p.required ? <>I have read the <button type="button" className="textlink red" style={{ fontSize: 14 }} onClick={() => setShowNotice(true)}>privacy notice</button> and agree to Cura using my data to run my account.</> : <>{p.title} <em className="muted">(optional)</em></>}<small>{p.detail}</small></span>
              </label>
            ))}
          </>}
          {err && <div className="callout err">{err}</div>}
          <button className="btn primary big" type="submit" disabled={busy || (mode === 'signup' && !consents.service)}>{mode === 'signup' ? 'Create account' : 'Sign in'}</button>
          {mode === 'login' && <span className="note">Local test sign-in by email. Real sign-in (email code) comes with the live backend.</span>}
        </>}
        <button type="button" className="textlink" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setErr(''); setBlocked(false); }}>
          {mode === 'signup' ? 'Already have an account? Sign in' : 'New to Cura? Create an account'}
        </button>
        {!notice && <div className="callout err">Can’t reach the Cura service. Start it with <span className="mono">npm run dev</span>.</div>}
      </form>
      {showNotice && notice && <NoticeDialog notice={notice} onClose={() => setShowNotice(false)} />}
    </div>
  );
}
