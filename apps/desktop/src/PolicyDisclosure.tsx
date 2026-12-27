import { useState } from 'react';
import { api, ApiError } from './api';
import { Modal } from './ui';

interface PolicyDocument { id: string; title: string; paragraphs: string[] }
interface PolicyManifest {
  version: string;
  status: 'draft' | 'approved';
  summary: string;
  operator: { name: string; contact: string; registeredAddress: string };
  publicationBlockers: string[];
  documents: PolicyDocument[];
}
interface PolicyAcknowledgement { id: string; version: string; kind: 'demo_acknowledgement'; at: string }

/** Available before sign-in. Signed-in callers may also save a draft acknowledgement. */
export function PolicyDisclosure({ buttonLabel = 'Terms & policies', signedIn = false }: {
  buttonLabel?: string;
  signedIn?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [manifest, setManifest] = useState<PolicyManifest | null>(null);
  const [ack, setAck] = useState<PolicyAcknowledgement | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function show() {
    setOpen(true);
    setManifest(null);
    setAck(null);
    setChecked(false);
    setError('');
    setBusy(true);
    try {
      const m = await api<PolicyManifest>('GET', '/policies');
      setManifest(m);
      if (signedIn) {
        const { records } = await api<{ records: PolicyAcknowledgement[] }>('GET', '/policies/acknowledgements');
        setAck(records.find((record) => record.version === m.version && record.kind === 'demo_acknowledgement') ?? null);
      }
    } catch (e) {
      setError((e as ApiError).message || 'Unable to load current policies.');
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!signedIn || !manifest || manifest.status !== 'draft' || !checked) return;
    setError('');
    setBusy(true);
    try {
      const result = await api<{ record: PolicyAcknowledgement }>('POST', '/policies/acknowledgements', { version: manifest.version, acknowledged: true });
      setAck(result.record);
      setChecked(false);
    } catch (e) {
      const err = e as ApiError;
      setError(err.message || 'Unable to save acknowledgement.');
      if (err.status === 409) { setManifest(null); setChecked(false); }
    } finally { setBusy(false); }
  }

  return <>
    <button className="btn sm" type="button" onClick={show}>{buttonLabel}</button>
    {open && <Modal label="Terms and policies" kicker={manifest ? `${manifest.status === 'draft' ? 'Internal demo draft' : 'Policies'} · ${manifest.version}` : 'Policies'} title="Reanderly terms & policies" onClose={() => setOpen(false)}>
      {!manifest && busy && <p role="status">Loading policies…</p>}
      {error && <div className="callout err" role="alert">{error}</div>}
      {!manifest && !busy && <button type="button" className="btn" onClick={show}>Load current policies</button>}
      {manifest && <>
        <div className="notice-doc">
          <div className="callout"><strong>{manifest.status === 'draft' ? 'Not approved for public use' : 'Policy notice'}</strong><p>{manifest.summary}</p></div>
          <div><h3>Operator details</h3><p>{manifest.operator.name}<br />{manifest.operator.registeredAddress}<br />{manifest.operator.contact}</p></div>
          {manifest.documents.map((doc) => <details key={doc.id}>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{doc.title}</summary>
            {doc.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          </details>)}
          {manifest.status === 'draft' && <div><h3>Before publication</h3><ul>{manifest.publicationBlockers.map((item) => <li key={item}>{item}</li>)}</ul></div>}
        </div>
        {signedIn && manifest.status === 'draft' && (ack
          ? <p className="note" role="status">Demo draft acknowledged on {new Date(ack.at).toLocaleDateString()}. This is not acceptance of binding Terms of Service.</p>
          : <label className="check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /><span>I understand that this is a development demo and these policies are drafts. This acknowledgement does not accept binding service terms.</span></label>)}
      </>}
      <div className="dialog-foot"><span className="spacer" />
        {signedIn && manifest?.status === 'draft' && !ack && <button type="button" className="btn primary" onClick={confirm} disabled={!checked || busy || !!error}>Acknowledge demo draft</button>}
        <button type="button" className="btn" onClick={() => setOpen(false)}>Close</button>
      </div>
    </Modal>}
  </>;
}
