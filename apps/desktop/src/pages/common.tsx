import type { ReactNode } from 'react';

export function PageHead({ kicker, title, sub, actions, chips }: { kicker: string; title: string; sub: ReactNode; actions?: ReactNode; chips?: ReactNode }) {
  return (
    <>
      <section className="page-head">
        <div className="head-text"><span className="kicker">{kicker}</span><h1>{title}</h1><p>{sub}</p></div>
        <span className="spacer" />
        {actions}
      </section>
      {chips && <div className="chips">{chips}</div>}
    </>
  );
}
