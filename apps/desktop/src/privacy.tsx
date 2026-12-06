import { useEffect, useState } from 'react';
import { api } from './api';
import { Modal } from './ui';

export interface Notice {
  version: string;
  fiduciary: { name: string; address: string; contact: string };
  dataWeCollect: string[];
  purposes: { id: string; required: boolean; title: string; detail: string }[];
  retention: string[];
  processors: string[];
  yourRights: string[];
  grievanceOfficer: { name: string; email: string; responseDays: number };
  children: string;
  languages: string;
}

export function useNotice() {
  const [n, setN] = useState<Notice | null>(null);
  useEffect(() => { api<Notice>('GET', '/privacy/notice').then(setN).catch(() => {}); }, []);
  return n;
}

export function NoticeDialog({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  return (
    <Modal label="Privacy notice" kicker={`Privacy notice · version ${notice.version}`} title="How Cura uses your data" onClose={onClose}>
      <div className="notice-doc">
        <div><h3>Who we are</h3>{notice.fiduciary.name}, {notice.fiduciary.address}. Contact: {notice.fiduciary.contact}.</div>
        <div><h3>What we collect</h3><ul>{notice.dataWeCollect.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>Why we use it</h3><ul>{notice.purposes.map((p) => <li key={p.id}><strong>{p.title}</strong>{p.required ? ' (needed for the service)' : ' (optional)'}: {p.detail}</li>)}</ul></div>
        <div><h3>How long we keep it</h3><ul>{notice.retention.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>Who processes it for us</h3><ul>{notice.processors.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>Your rights</h3><ul>{notice.yourRights.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>Grievance Officer</h3>{notice.grievanceOfficer.name}, {notice.grievanceOfficer.email}. We reply within {notice.grievanceOfficer.responseDays} days. If you are not satisfied, you can complain to the Data Protection Board of India.</div>
        <div><h3>Children</h3>{notice.children}</div>
        <div><h3>Languages</h3>{notice.languages}</div>
      </div>
      <div className="dialog-foot"><span className="spacer" /><button className="btn primary" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
