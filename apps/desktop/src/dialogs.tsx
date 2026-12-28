import { useEffect, useRef, useState } from 'react';
import { api, ApiError, desktop, type Order, type Project, type Session } from './api';
import { ARTS, rupees } from './format';
import { Modal, useCura } from './ui';

const AMOUNTS = [20000, 50000, 100000, 200000];
const METHODS = ['UPI', 'Card', 'Net banking'];

export function CreditsDialog({ onClose }: { onClose: () => void }) {
  const { user, status, refresh, toast } = useCura();
  const [amt, setAmt] = useState(1);
  const [method, setMethod] = useState(0);
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [paymentMode, setPaymentMode] = useState<{provider: string; enabled: boolean} | null>(null);
  const creating = useRef(false);
  useEffect(() => { api<{provider:string; enabled:boolean}>('GET', '/payments/options').then(setPaymentMode).catch(() => setPaymentMode({provider:'unavailable', enabled:false})); }, []);
  const bal = status?.balance ?? 0;
  const start = async () => {
    if (creating.current) return;
    const amount = AMOUNTS[amt];
    const paymentMethod = METHODS[method];
    const storageKey = ['reanderly.checkout', user.id, amount, paymentMethod].join('.');
    const sandbox = paymentMode?.provider === 'cashfree_sandbox';
    creating.current = true;
    setBusy(true);
    try {
      const requestId = (sandbox ? localStorage.getItem(storageKey) : null) || crypto.randomUUID();
      if (sandbox) localStorage.setItem(storageKey, requestId);
      setOrder(await api<Order>('POST', '/payments/orders', { amount, method: paymentMethod, requestId }));
      if (sandbox) localStorage.removeItem(storageKey);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      creating.current = false;
      setBusy(false);
    }
  };
  // Stand-in for the payment provider's page. The server only credits a verified, signed payment event.
  const simulate = async (outcome: 'success' | 'fail') => {
    if (!order) return;
    setBusy(true);
    try {
      const r = await api<{ order: Order }>('POST', `/payments/orders/${order.id}/simulate`, { outcome });
      setOrder(r.order);
      await refresh();
      if (r.order.status === 'paid') toast(`${rupees(r.order.amount, false)} added (simulated payment).`);
    } catch (e) { toast((e as ApiError).message, true); } finally { setBusy(false); }
  };
  const checkPayment = async () => {
    if (!order) return;
    setBusy(true);
    try {
      const next = await api<Order>('GET', '/payments/orders/' + encodeURIComponent(order.id));
      setOrder(next); await refresh();
      if (next.status === 'paid') toast('Cashfree sandbox payment verified. Test credits added.');
      else toast('Payment is not confirmed yet. No test credits added.');
    } catch (e) { toast((e as ApiError).message, true); } finally { setBusy(false); }
  };
  const openCheckout = async () => {
    if (!order?.checkoutUrl) return;
    try {
      const url = new URL(order.checkoutUrl);
      if (url.origin !== 'https://payments-test.cashfree.com' || !url.pathname.startsWith('/links/')) throw new Error('Unexpected test payment URL.');
      if (desktop) await desktop.openCashfreeCheckout(url.href);
      else window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch (e) { toast((e as Error).message, true); }
  };
  const sandbox = order?.provider === 'cashfree_sandbox';
  if (order) return (
    <Modal label="Payment" kicker="Wallet · payment" title={order.status === 'paid' ? 'Credits added' : order.status === 'failed' ? 'Payment failed' : `Pay ${rupees(order.amount, false)}`} onClose={onClose} narrow>
      {order.status === 'created' && sandbox && <>
        <div className="callout"><span className="chip sim">Cashfree sandbox</span>Open the real test checkout in your browser. This is not a real payment and credits have no cash value.</div>
        <div className="mono muted">Order {order.id}</div>
        <div className="dialog-foot"><button className="btn glass" onClick={openCheckout} disabled={busy || !order.checkoutUrl}>Open test checkout</button><span className="spacer" /><button className="btn glass primary" onClick={checkPayment} disabled={busy}>Check payment status</button></div>
      </>}
      {order.status === 'created' && !sandbox && <>
        <div className="callout"><span className="chip sim">Simulated</span>Real payments are not enabled. Choose what the payment page would return. Nothing is charged.</div>
        <div className="mono muted" style={{ fontSize: 13 }}>Order {order.id} · {order.method}</div>
        <div className="dialog-foot"><button className="btn glass" onClick={() => simulate('fail')} disabled={busy}>Simulate a failed payment</button><span className="spacer" /><button className="btn glass primary" onClick={() => simulate('success')} disabled={busy}>Simulate a successful payment</button></div>
      </>}
      {order.status === 'paid' && <>
        <div className="callout"><span className="chip sim">{sandbox ? 'Cashfree sandbox' : 'Simulated'}</span>{rupees(order.amount, false)} of test credit was added after server verification. No real money was charged.</div>
        <div className="dialog-foot"><span className="muted">Balance: <strong style={{ color: 'var(--text)' }}>{rupees(bal)}</strong></span><span className="spacer" /><button className="btn glass primary" onClick={onClose}>Done</button></div>
      </>}
      {order.status === 'failed' && <>
        <div className="callout err">The payment didn’t go through. No money was taken and no credits were added.</div>
        <div className="dialog-foot"><span className="spacer" /><button className="btn glass" onClick={onClose}>Close</button><button className="btn glass primary" onClick={() => setOrder(null)}>Try again</button></div>
      </>}
    </Modal>
  );
  return (
    <Modal label="Add credits" kicker="Wallet" title="Add credits" onClose={onClose}>
      <div className="amounts">
        {AMOUNTS.map((v, i) => {
          const min = Math.floor(v / 100);
          return (
            <button key={v} className={`amount${amt === i ? ' on' : ''}`} onClick={() => setAmt(i)} aria-pressed={amt === i}>
              <strong>{rupees(v, false)}</strong><span>≈ {Math.floor(min / 60)} h {min % 60} m of Blender</span>
            </button>
          );
        })}
      </div>
      <div className="field">
        <span className="lbl">Pay with</span>
        <div style={{ display: 'flex', gap: 10 }}>
          {METHODS.map((m, i) => <button key={m} className={`chip-btn${method === i ? ' on' : ''}`} onClick={() => setMethod(i)} aria-pressed={method === i}>{m}</button>)}
        </div>
      </div>
      <div className="callout"><span className="chip sim">{paymentMode?.provider === 'cashfree_sandbox' ? 'Cashfree sandbox' : 'Demo'}</span>{!paymentMode ? 'Checking payment availability…' : !paymentMode.enabled ? 'Payments are disabled in this pilot.' : 'Only test credits are available. No real money will be charged.'}</div>
      <div className="dialog-foot">
        <span className="muted" style={{ fontSize: 14 }}>Balance after payment: <strong style={{ color: 'var(--text)' }}>{rupees(bal + AMOUNTS[amt])}</strong></span>
        <span className="spacer" />
        <button className="btn glass" onClick={onClose}>Cancel</button>
        <button className="btn glass primary" onClick={start} disabled={busy || !paymentMode?.enabled}>Continue to pay {rupees(AMOUNTS[amt], false)}</button>
      </div>
    </Modal>
  );
}

/** An app opens only with at least 15 minutes of credit. */
export function LowCreditDialog({ appId, onClose }: { appId: string; onClose: () => void }) {
  const { apps, status, open } = useCura();
  const a = apps.find((x) => x.id === appId);
  const need = Math.ceil(((a?.ratePerHour ?? 0) * 15) / 60);
  return (
    <Modal label="Not enough credit" kicker="Wallet" title="Not enough credit" onClose={onClose} narrow>
      <p className="dlg-p">{a?.name} needs at least 15 minutes of credit to open: {rupees(need)} at ₹{(a?.ratePerHour ?? 0) / 100}/h. You have {rupees(status?.balance ?? 0)}.</p>
      <div className="dialog-foot"><span className="spacer" /><button className="btn glass" onClick={onClose}>Not now</button><button className="btn glass primary" onClick={() => open({ kind: 'credits' })}>Add credits</button></div>
    </Modal>
  );
}

/** One app at a time. */
export function SwapDialog({ from, to, onClose, onConfirm }: { from: string; to: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal label={`Stop ${from} and launch ${to}?`} kicker="One app at a time" title={`Stop ${from} and launch ${to}?`} onClose={onClose} narrow>
      <p className="dlg-p">Only one app runs at a time. {from} will close; anything saved to Cloud Drive stays. Save your work in {from} first.</p>
      <div className="dialog-foot"><span className="spacer" /><button className="btn glass" onClick={onClose}>Keep {from}</button><button className="btn glass primary" onClick={onConfirm}>Stop and launch {to}</button></div>
    </Modal>
  );
}

/** Shown once when a session stopped on its own (₹0, idle, limit, offline). */
export function StoppedDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const { open } = useCura();
  const credit = /₹0/.test(session.stopReason ?? '');
  return (
    <Modal label="Session stopped" kicker="Session stopped" title={`${session.app ?? 'Your app'} stopped`} onClose={onClose} narrow>
      <div className="callout warn"><strong>{session.stopReason}.</strong></div>
      <p className="dlg-p">It ran {session.billedMinutes} min and cost {rupees(session.cost)}. Files already saved to Cloud Drive remain there; unsaved guest work is not recovered by this demo.</p>
      <div className="dialog-foot"><span className="spacer" />{credit && <button className="btn glass" onClick={() => open({ kind: 'credits' })}>Add credits</button>}<button className="btn glass primary" onClick={onClose}>OK</button></div>
    </Modal>
  );
}

export function CoverDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { projects, refresh, toast } = useCura();
  const p = projects.find((x) => x.id === projectId);
  const [pick, setPick] = useState(p?.cover ?? 1);
  const [showTitle, setShowTitle] = useState(p?.showTitleOnCover ?? true);
  if (!p) return null;
  const save = async (cover: number | null) => {
    try { await api('PATCH', '/projects/' + p.id, { cover, showTitleOnCover: showTitle }); await refresh(); onClose(); }
    catch (e) { toast((e as ApiError).message, true); }
  };
  return (
    <Modal label="Project cover" kicker="Project cover" title={p.name} onClose={onClose}>
      <div style={{ display: 'grid', gridTemplateColumns: '400px minmax(0, 1fr)', gap: 26 }}>
        <div style={{ position: 'relative', height: 225, borderRadius: 8, overflow: 'hidden', background: ARTS[pick] }}>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(200deg, rgba(0,0,0,0) 38%, rgba(0,0,0,.72))' }} />
          {showTitle && <span style={{ position: 'absolute', left: 18, right: 18, bottom: 16, fontSize: 38, lineHeight: 0.9, fontWeight: 900, letterSpacing: '-0.03em', textTransform: 'uppercase' }}>{p.name}</span>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="chip-btn on">Cura pattern</button>
            <button className="chip-btn" disabled title="Coming soon">Use a render</button>
            <button className="chip-btn" disabled title="Coming soon">Upload image</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            {ARTS.map((a, k) => <button key={k} aria-label={`Cover option ${k + 1}`} aria-pressed={pick === k} onClick={() => setPick(k)} style={{ height: 66, padding: 0, border: 0, borderRadius: 6, background: a, outline: pick === k ? '3px solid var(--red-text)' : 0, outlineOffset: 2 }} />)}
          </div>
          <label className="check" style={{ alignItems: 'center' }}>
            <button role="switch" aria-checked={showTitle} className="switch" style={{ justifySelf: 'start' }} onClick={() => setShowTitle(!showTitle)} aria-label="Show project title on the cover" />
            Show project title on the cover
          </label>
        </div>
      </div>
      <div className="dialog-foot">
        {p.cover != null && <button className="textlink red" onClick={() => save(null)}>Remove cover</button>}
        <span className="spacer" />
        <button className="btn glass" onClick={onClose}>Cancel</button>
        <button className="btn glass primary" onClick={() => save(pick)}>Save cover</button>
      </div>
    </Modal>
  );
}

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const { refresh, go, toast } = useCura();
  const [name, setName] = useState('');
  const [appId, setAppId] = useState('blender');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState('');
  const create = async () => {
    try {
      const p = await api<Project>('POST', '/projects', { name, appId, description: desc });
      await refresh();
      toast(`Created ${p.name}. Its folder is D:\\Projects\\${p.name}.`);
      go('project', p.id);
    } catch (e) { setErr((e as ApiError).message); }
  };
  return (
    <Modal label="New project" kicker="Projects" title="New project" onClose={onClose} narrow>
      <div className="field"><label htmlFor="pn">Name</label><input id="pn" className="input" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') create(); }} /></div>
      <div className="field">
        <span className="lbl">Opens with</span>
        <div style={{ display: 'flex', gap: 10 }}>
          {[['blender', 'Blender'], ['resolve', 'DaVinci Resolve']].map(([id, n]) => <button key={id} className={`chip-btn${appId === id ? ' on' : ''}`} aria-pressed={appId === id} onClick={() => setAppId(id)}>{n}</button>)}
        </div>
      </div>
      <div className="field"><label htmlFor="pd">Description (optional)</label><textarea id="pd" className="input" value={desc} maxLength={400} onChange={(e) => setDesc(e.target.value)} /></div>
      {err && <div className="callout err">{err}</div>}
      <div className="dialog-foot"><span className="spacer" /><button className="btn glass" onClick={onClose}>Cancel</button><button className="btn glass primary" onClick={create} disabled={!name.trim()}>Create project</button></div>
    </Modal>
  );
}

export function NewRenderDialog({ projectId, onClose }: { projectId?: string; onClose: () => void }) {
  const { projects, refresh, go, toast } = useCura();
  const blender = projects.filter((p) => p.appId === 'blender');
  const [pid, setPid] = useState(projectId && blender.some((p) => p.id === projectId) ? projectId : blender[0]?.id ?? '');
  const [name, setName] = useState('');
  const [frames, setFrames] = useState(50);
  const [err, setErr] = useState('');
  const create = async () => {
    try {
      await api('POST', '/renders', { projectId: pid, name: name || 'Render', frames });
      await refresh();
      toast('Simulated render queued. No real GPU is allocated.');
      onClose();
      go('renders');
    } catch (e) { setErr((e as ApiError).message); }
  };
  return (
    <Modal label="New render" kicker="Renders" title="New render" onClose={onClose} narrow>
      {blender.length === 0 ? <div className="callout">Cloud renders work with Blender projects. Create a Blender project first.</div> : <>
        <div className="field"><label htmlFor="rp">Project</label>
          <select id="rp" className="input" value={pid} onChange={(e) => setPid(e.target.value)}>{blender.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </div>
        <div className="field"><label htmlFor="rn">Name</label><input id="rn" className="input" value={name} placeholder="Kitchen stills" maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="rf">Frames</label><input id="rf" className="input" type="number" min={1} max={10000} value={frames} onChange={(e) => setFrames(Math.max(1, Number(e.target.value) || 1))} /></div>
        <div className="callout">Estimated cost: <strong>{rupees(frames * 120)}</strong> at ₹1.20 per frame (placeholder price).</div>
      </>}
      {err && <div className="callout err">{err}</div>}
      <div className="dialog-foot"><span className="spacer" /><button className="btn glass" onClick={onClose}>Cancel</button><button className="btn glass primary" onClick={create} disabled={!pid}>Queue render</button></div>
    </Modal>
  );
}
