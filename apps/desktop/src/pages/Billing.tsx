import { useEffect, useState } from 'react';
import { api, type Txn } from '../api';
import { duration, rupees, when } from '../format';
import { Block, Table, Tiles, useCura } from '../ui';
import { PageHead } from './common';

export default function Billing() {
  const { status, open, apps } = useCura();
  const [txns, setTxns] = useState<Txn[]>([]);
  useEffect(() => { api<{ txns: Txn[] }>('GET', '/wallet').then((r) => setTxns(r.txns)).catch(() => {}); }, [status?.balance]);

  const bal = status?.balance ?? 0;
  const blenderRate = apps.find((a) => a.id === 'blender')?.ratePerHour ?? 6000;
  const month = new Date().getMonth();
  const live = status?.session?.cost ?? 0; // running session is charged live, listed when it stops
  const spentMonth = live - txns.filter((t) => t.amount < 0 && new Date(t.at).getMonth() === month).reduce((s, t) => s + t.amount, 0);

  // Spend per day, last 14 days
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 13 + i); return d; });
  const per = days.map((d, i) => (i === 13 ? live : 0) - txns.filter((t) => t.amount < 0 && new Date(t.at).toDateString() === d.toDateString()).reduce((s, t) => s + t.amount, 0));
  const max = Math.max(1, ...per);

  const exportCsv = () => {
    const rows = [['Date', 'What', 'Amount (INR)', 'Balance (INR)', 'Simulated'], ...txns.map((t) => [t.at, t.what, (t.amount / 100).toFixed(2), (t.balanceAfter / 100).toFixed(2), t.simulated ? 'yes' : 'no'])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'cura-statement.csv';
    a.click();
  };

  return (
    <>
      <PageHead kicker="Wallet" title="Credits & billing" sub="Prepaid in ₹. Apps are billed per minute while they run."
        actions={<><button className="btn" onClick={exportCsv} disabled={!txns.length}>Download statement</button><button className="btn primary" onClick={() => open({ kind: 'credits' })}>Add credits</button></>} />
      <div className="body">
        <Block span={5} title="Balance">
          <Tiles items={[
            { l: 'Credits left', v: rupees(bal), sub: `≈ ${duration(Math.floor(bal / (blenderRate / 60)))} of Blender`, size: 32, color: status?.lowCredit ? '#FBBF24' : undefined },
            { l: 'This month', v: rupees(spentMonth, false), sub: 'spent' },
            { l: 'Low-credit warning', v: '15 min', sub: 'before ₹0' },
            { l: 'Billing', v: 'Per minute', sub: 'while an app runs', size: 20 }
          ]} />
        </Block>
        <Block span={7} title="Spend, last 14 days">
          <div className="chart" role="img" aria-label={`Daily spend over the last 14 days, highest ${rupees(max, false)}`}>
            {per.map((v, i) => (
              <div key={i} className={`col${i === 13 ? ' today' : ''}`}>
                <span>{v ? rupees(v, false) : ''}</span>
                <div style={{ height: Math.max(2, Math.round((v / max) * 130)) }} />
                <span>{days[i].getDate()}</span>
              </div>
            ))}
          </div>
        </Block>
        <Block title="Transactions" note="Billed per minute">
          <Table cols="150px minmax(0, 1fr) 220px 130px" head={['Date', 'What', 'Amount', 'Balance']} empty="No transactions yet. Add credits to get started."
            rows={txns.map((t) => ({ key: t.id, cells: [<span className="dim">{when(t.at)}</span>, <span className="wrap">{t.what}</span>, t.simulated ? <span className="end" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}><span className="chip sim">Simulated</span><span className="dim">+ {rupees(t.amount)}</span></span> : <span className="dim end" style={{ color: '#E5E5E5' }}>{t.amount < 0 ? '− ' + rupees(-t.amount) : '+ ' + rupees(t.amount)}</span>, <span className="dim end" style={{ color: '#E5E5E5' }}>{rupees(t.balanceAfter)}</span>] }))} />
        </Block>
      </div>
    </>
  );
}
