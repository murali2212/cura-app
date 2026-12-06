import { AppCard, Block, Table, useCura } from '../ui';
import { PageHead } from './common';

export default function Apps() {
  const { apps, sel, status, launch } = useCura();
  const a = apps.find((x) => x.id === sel) ?? apps[0];
  if (!a) return <PageHead kicker="Apps" title="Apps" sub="Loading…" />;
  const running = status?.session?.appId === a.id;
  const can = a.status === 'available';
  const need = a.ratePerHour ? a.ratePerHour / 4 / 100 : 0;
  return (
    <>
      <PageHead kicker="Apps" title="Apps" sub="Each app opens in its own window on your PC. One app runs at a time." />
      <div className="body">
        <Block bare>
          <div className="row">{apps.map((x) => <div key={x.id} style={{ borderRadius: 6, boxShadow: x.id === a.id ? '0 0 0 2px var(--red)' : undefined }}><AppCard a={x} w={200} h={300} big /></div>)}</div>
        </Block>
        <Block span={7} title={`${a.name}${a.version ? ' ' + a.version : ''}`}
          action={can ? <button className="btn primary big" onClick={() => launch(a.id, null)} disabled={running || !!status?.session}>{running ? 'Running' : '▶  Launch ' + a.name}</button> : <button className="btn big" disabled title="Coming soon">Notify me</button>}>
          <Table cols="minmax(0, 1fr) 260px" rows={can ? [
            { key: 's', cells: ['Status', <span className="end chip live" key="c" style={{ justifySelf: 'end' }}>{running ? 'Running' + (status?.session?.project ? ' · ' + status.session.project : '') : 'Available'}</span>] },
            { key: 'm', cells: ['Machine', <span className="end dim" key="m">RTX 4090 · 24 GB VRAM (simulated)</span>] },
            { key: 'p', cells: ['Price', <span className="end dim" key="p">₹{(a.ratePerHour ?? 0) / 100}/h · billed per minute</span>] },
            { key: 'o', cells: ['Opens in', <span className="end dim" key="o">its own window</span>] },
            { key: 'v', cells: ['Versions', <span className="end dim" key="v">{a.versions.join(' · ')}</span>] }
          ] : [
            { key: 's', cells: ['Status', <span className="chip grey" key="c">{a.status === 'coming_soon' ? 'Coming soon' : 'Planned'}</span>] },
            { key: 'p', cells: ['Price', <span className="dim" key="p">Announced before launch</span>] }
          ]} />
        </Block>
        <Block span={5} title="Before you open an app">
          <ul className="bullets">
            <li>You need at least 15 minutes of credit to open an app{need ? ` (₹${need} for ${a.name})` : ''}.</li>
            <li>Only one app runs at a time. Stop the first one before opening another.</li>
            <li>Sessions stop on their own at ₹0, after 20 min idle, at your project's spending limit, or after 5 min offline.</li>
          </ul>
        </Block>
      </div>
    </>
  );
}
