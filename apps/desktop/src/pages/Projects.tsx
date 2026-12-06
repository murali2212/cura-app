import { useState } from 'react';
import { bytes } from '../format';
import { Block, ProjectCard, useCura } from '../ui';
import { PageHead } from './common';

export default function Projects() {
  const { projects, open } = useCura();
  const [filter, setFilter] = useState<'all' | 'blender' | 'resolve'>('all');
  const list = projects.filter((p) => filter === 'all' || p.appId === filter);
  const total = projects.reduce((t, p) => t + p.sizeBytes, 0);
  return (
    <>
      <PageHead kicker="Projects" title="Projects" sub={`${projects.length} project${projects.length === 1 ? '' : 's'} · ${bytes(total)} in Cloud Drive`}
        actions={<button className="btn primary" onClick={() => open({ kind: 'newProject' })}>+ New project</button>}
        chips={(['all', 'blender', 'resolve'] as const).map((c) => <button key={c} className={`chip-btn${filter === c ? ' on' : ''}`} aria-pressed={filter === c} onClick={() => setFilter(c)}>{{ all: 'All', blender: 'Blender', resolve: 'Resolve' }[c]}</button>)} />
      <div className="body">
        <Block bare>
          {list.length === 0
            ? <div className="empty">{projects.length === 0 ? 'No projects yet. A project is a folder on Cloud Drive plus the app it opens with.' : 'No projects for this app.'} <button className="textlink red" onClick={() => open({ kind: 'newProject' })}>Create a project</button></div>
            : <div className="grid4">{list.map((p) => <ProjectCard key={p.id} p={p} w="100%" h={200} showBar={false} />)}</div>}
        </Block>
      </div>
    </>
  );
}
