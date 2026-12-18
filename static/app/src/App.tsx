import { lazy, Suspense } from 'react';
import type { AppContext, Host, UnlatchApi } from './api/types';
import { IssuePanel } from './surfaces/IssuePanel';
import { PanelSkeleton } from './components/PanelStates';

// The pages pull in heavier Atlaskit components (user picker, table, modal), so the
// issue panel, which loads on every work item, doesn't wait for them.
const ProjectPage = lazy(() => import('./surfaces/ProjectPage').then((m) => ({ default: m.ProjectPage })));
const AdminPage = lazy(() => import('./surfaces/AdminPage').then((m) => ({ default: m.AdminPage })));

/** Routes by module: the issue panel, the project page or the admin page. */
export function App({ api, host, ctx }: { api: UnlatchApi; host: Host; ctx: AppContext }) {
  if (ctx.module === 'project' || ctx.module === 'admin') {
    return (
      <Suspense fallback={<div className="page"><p className="loading-line" role="status">Loading Unlatch…</p></div>}>
        {ctx.module === 'project'
          ? <ProjectPage key={ctx.projectKey} api={api} host={host} projectKey={ctx.projectKey ?? ''} projectName={ctx.projectName} />
          : <AdminPage api={api} host={host} />}
      </Suspense>
    );
  }
  if (!ctx.issueKey) {
    return <div className="panel"><p className="helper">Open a work item to see its moves.</p></div>;
  }
  return (
    <Suspense fallback={<div className="panel"><PanelSkeleton /></div>}>
      <IssuePanel key={ctx.issueKey} api={api} host={host} issueKey={ctx.issueKey} />
    </Suspense>
  );
}
