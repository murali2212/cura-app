import { useState } from 'react';
import { api, ApiError, type Project } from './api';
import { ARTS, rupees } from './format';
import { Modal, useCura } from './ui';

const AMOUNTS = [20000, 50000, 100000, 200000];
const METHODS = ['UPI', 'Card', 'Net banking'];

export function CreditsDialog({ onClose }: { onClose: () => void }) {
  const { status, refresh, toast } = useCura();
  const [amt, setAmt] = useState(1);
  const [method, setMethod] = useState(0);
  const [busy, setBusy] = useState(false);
  const bal = status?.balance ?? 0;
  const pay = async () => {
    setBusy(true);
    try {
      await api('POST', '/wallet/topup', { amount: AMOUNTS[amt], method: METHODS[method] });
      await refresh();
      toast(`${rupees(AMOUNTS[amt], false)} of test credits added.`);
      onClose();
    } catch (e) { toast((e as ApiError).message, true); } finally { setBusy(false); }
  };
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
      <div className="callout"><span className="chip sim">Simulated</span>Payments are not connected yet. Nothing will be charged; test credits are added so you can try the app.</div>
      <div className="dialog-foot">
        <span className="muted" style={{ fontSize: 14 }}>New balance: <strong style={{ color: 'var(--text)' }}>{rupees(bal + AMOUNTS[amt])}</strong></span>
        <span className="spacer" />
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={pay} disabled={busy}>Add {rupees(AMOUNTS[amt], false)}</button>
      </div>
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
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={() => save(pick)}>Save cover</button>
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
      <div className="dialog-foot"><span className="spacer" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={create} disabled={!name.trim()}>Create project</button></div>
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
      toast('Render queued. It runs on a cloud GPU even with no app open.');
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
      <div className="dialog-foot"><span className="spacer" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={create} disabled={!pid}>Queue render</button></div>
    </Modal>
  );
}
