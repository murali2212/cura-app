import { useEffect, useState } from 'react';
import { api } from './api';
import { Modal } from './ui';

export interface Notice {
  lang: 'en' | 'hi';
  version: string;
  status?: 'draft' | 'approved';
  disclaimer?: string;
  fiduciary: { name: string; address: string; contact: string };
  dataWeCollect: string[];
  purposes: { id: string; required: boolean; title: string; detail: string }[];
  retention: string[];
  processors: string[];
  yourRights: string[];
  grievanceOfficer: { name: string; email: string; responseDays: number };
  children: string;
  languages: string;
  whereStored?: string;
  security?: string;
  withdraw?: string;
  board?: string;
}

export function useNotice(lang: 'en' | 'hi' = 'en') {
  const [n, setN] = useState<Notice | null>(null);
  useEffect(() => { api<Notice>('GET', '/privacy/notice?lang=' + lang).then(setN).catch(() => {}); }, [lang]);
  return n;
}

const HEAD = {
  en: ['Who we are', 'What we collect', 'Why we use it', 'How long we keep it', 'Who processes it for us', 'Security', 'Withdrawing consent', 'Your rights', 'Grievance Officer', 'Children', 'Languages', 'How Reanderly uses your data', 'Close'],
  hi: ['हम कौन हैं', 'हम क्या एकत्र करते हैं', 'हम इसका उपयोग क्यों करते हैं', 'हम इसे कितने समय रखते हैं', 'इसे हमारे लिए कौन संसाधित करता है', 'सुरक्षा', 'सहमति वापस लेना', 'आपके अधिकार', 'शिकायत अधिकारी', 'बच्चे', 'भाषाएँ', 'Reanderly आपके डेटा का उपयोग कैसे करता है', 'बंद करें']
};

export function NoticeDialog({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const H = HEAD[notice.lang === 'hi' ? 'hi' : 'en'];
  return (
    <Modal label="Privacy notice" kicker={`${notice.status === 'draft' ? 'Draft privacy notice' : 'Privacy notice'} · version ${notice.version}`} title={H[11]} onClose={onClose}>
      <div className="notice-doc">
        {notice.disclaimer && <div className="callout">{notice.disclaimer}</div>}
        <div><h3>{H[0]}</h3>{notice.fiduciary.name}, {notice.fiduciary.address}. Contact: {notice.fiduciary.contact}.</div>
        <div><h3>{H[1]}</h3><ul>{notice.dataWeCollect.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>{H[2]}</h3><ul>{notice.purposes.map((p) => <li key={p.id}><strong>{p.title}</strong>{p.required ? ' (needed for the service)' : ' (optional)'}: {p.detail}</li>)}</ul></div>
        <div><h3>{H[3]}</h3><ul>{notice.retention.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>{H[4]}</h3><ul>{notice.processors.map((x) => <li key={x}>{x}</li>)}</ul>{notice.whereStored && <p style={{ margin: '8px 0 0' }}>{notice.whereStored}</p>}</div>
        {notice.security && <div><h3>{H[5]}</h3>{notice.security}</div>}
        {notice.withdraw && <div><h3>{H[6]}</h3>{notice.withdraw}</div>}
        <div><h3>{H[7]}</h3><ul>{notice.yourRights.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h3>{H[8]}</h3>{notice.grievanceOfficer.name}, {notice.grievanceOfficer.email}. {notice.board ?? ''}</div>
        <div><h3>{H[9]}</h3>{notice.children}</div>
        <div><h3>{H[10]}</h3>{notice.languages}</div>
      </div>
      <div className="dialog-foot"><span className="spacer" /><button className="btn primary" onClick={onClose}>{H[12]}</button></div>
    </Modal>
  );
}
