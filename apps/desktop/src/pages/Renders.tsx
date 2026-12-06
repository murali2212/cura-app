import { useEffect, useState } from 'react';
import { api, ApiError, type Render } from '../api';
import { rupees } from '../format';
import { Block, PBar, Strong, Table, Tiles, useCura } from '../ui';
import { PageHead } from './common';

export const RENDER_COLS = 'minmax(0, 1fr) 140px 110px 170px 140px 90px 100px';
export const RENDER_HEAD = ['Render', 'Project', 'Frames', 'Progress', 'Status', 'Cost', ''];
const LABEL = { queued: ['Queued', 'grey'], rendering: ['Rendering', 'live'], done: ['Done', 'ok'], failed: ['Failed', 'bad'], cancelled: ['Cancelled', 'grey'] } as const;

export function RenderRow(r: Render, reload: () => void) {
  const act = (a: string) => api('POST', `/renders/${r.id}/${a}`).then(reload).catch((e: ApiError) => alert(e.message));
  const [label, tone] = LABEL[r.state];
  return {
    key: r.id,
    cells: [
      <Strong t={r.name} />, <span className="dim">{r.project}</span>, <span className="dim">{r.done} / {r.frames}</span>,
      <PBar pct={(r.done / r.frames) * 100} live={r.state === 'rendering'} />,
      <span className={`chip ${tone}`} title={r.error}>{label}{r.error ? ' · ' + r.error : ''}</span>,
      <span className="dim">{r.cost ? rupees(r.cost) : '—'}</span>,
      r.state === 'queued' || r.state === 'rendering' ? <button className="btn xs end" onClick={() => act('cancel')}>Cancel</button>
        : r.state === 'failed' || r.state === 'cancelled' ? <button className="btn xs end" onClick={() => act('rerun')}>Re-run</button>
        : <span className="chip grey end" title="Output files go to the project's renders folder once real GPUs are connected">Saved</span>
    ]
  };
}

export default function Renders() {
  const { open, status } = useCura();
  const [list, setList] = useState<Render[]>([]);
  const load = () => { api<Render[]>('GET', '/renders').then(setList).catch(() => {}); };
  useEffect(load, [status?.rendering, status?.balance]);
  const live = list.find((r) => r.state === 'rendering');
  const queued = list.filter((r) => r.state === 'queued');
  const today = list.filter((r) => r.state === 'done' && new Date(r.createdAt).toDateString() === new Date().toDateString());
  const spent = list.reduce((t, r) => t + r.cost, 0);
  return (
    <>
      <PageHead kicker="Renders" title="Render queue" sub="Renders run on cloud GPUs, even when no app is open." actions={<button className="btn primary" onClick={() => open({ kind: 'newRender' })}>+ New render</button>} />
      <div className="body">
        <Block>
          <Tiles cols={4} items={[
            { l: 'Rendering', v: live ? '1' : '0', sub: live ? `${live.name} · ${Math.round((live.done / live.frames) * 100)}%` : 'Nothing running', size: 30, color: live ? 'var(--live)' : undefined },
            { l: 'Queued', v: String(queued.length), sub: queued[0]?.name },
            { l: 'Finished today', v: String(today.length), sub: today.length ? rupees(today.reduce((t, r) => t + r.cost, 0)) : undefined },
            { l: 'Spent on renders', v: rupees(spent, false), sub: 'all time' }
          ]} />
        </Block>
        <Block title="Queue">
          <Table cols={RENDER_COLS} head={RENDER_HEAD} empty="No renders yet. Start one from a Blender project." rows={list.map((r) => RenderRow(r, load))} />
        </Block>
      </div>
    </>
  );
}
