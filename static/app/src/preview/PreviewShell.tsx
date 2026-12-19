// Local preview with sample data, for screenshots and for people who want to see
// Unlatch without installing it. It is never presented as a live Jira site: the
// ribbon says so, and Jira's answers are simulated (see previewApi.ts).

import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';
import { useEffect, useMemo, useState } from 'react';
import type { Root } from 'react-dom/client';
import { App } from '../App';
import type { ModuleKind } from '../api/types';
import { Logo } from '../components/Glyphs';
import { PREVIEW_ITEMS, VIEWERS, previewApi, previewHost, store, type PreviewScenario, type PreviewViewer } from './previewApi';

type Theme = 'light' | 'dark';

interface State {
  module: ModuleKind;
  theme: Theme;
  viewer: PreviewViewer;
  item: string;
  scenario: PreviewScenario;
}

const SCENARIOS: Record<PreviewScenario, string> = {
  live: 'Jira answers (simulated)',
  'no-oracle': 'Jira doesn’t answer',
  disagrees: 'Jira disagrees on Withdraw',
  loading: 'Still loading',
  error: 'Can’t read the workflow',
};

function fromUrl(): State {
  const q = new URLSearchParams(location.search);
  const pick = <T extends string>(k: string, allowed: readonly T[], d: T): T => (allowed.includes(q.get(k) as T) ? (q.get(k) as T) : d);
  const delay = q.get('delay');
  if (delay !== null && !Number.isNaN(Number(delay))) store.delayMs = Number(delay);
  return {
    module: pick('module', ['panel', 'project', 'admin'] as const, 'panel'),
    theme: pick('theme', ['light', 'dark'] as const, matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    viewer: pick('viewer', ['priya', 'dana', 'sam', 'alex'] as const, 'priya'),
    item: pick('item', PREVIEW_ITEMS, 'UNLP-1'),
    scenario: pick('scenario', ['live', 'no-oracle', 'disagrees', 'loading', 'error'] as const, 'live'),
  };
}

function toUrl(s: State) {
  const q = new URLSearchParams(location.search);
  q.set('preview', '');
  (Object.keys(s) as (keyof State)[]).forEach((k) => q.set(k, s[k]));
  history.replaceState(null, '', `${location.pathname}?${q.toString().replace('preview=&', 'preview&')}`);
}

function Shell() {
  const [s, setS] = useState<State>(fromUrl);
  const [toast, setToast] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const host = useMemo(() => previewHost((t) => setToast(t)), []);

  useEffect(() => {
    store.viewer = s.viewer;
    store.scenario = s.scenario;
    toUrl(s);
    setEpoch((e) => e + 1);
  }, [s]);

  useEffect(() => {
    setGlobalTheme({ light: 'light', dark: 'dark', colorMode: s.theme, spacing: 'spacing', typography: 'typography' });
  }, [s.theme]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const set = <K extends keyof State>(k: K, v: State[K]) => setS((p) => ({ ...p, [k]: v }));
  const ctx = { module: s.module, issueKey: s.item, projectKey: 'UNLP', projectName: 'Purchase requests (practice)' };
  const issue = store.issues[s.item];

  return (
    <div className="preview-shell">
      <div className="ribbon" role="region" aria-label="Preview controls">
        <span className="ribbon-title"><Logo size={16} dark={s.theme === 'dark'} />Preview with sample data</span>
        <label>Module
          <select value={s.module} onChange={(e) => set('module', e.target.value as ModuleKind)}>
            <option value="panel">Work item panel</option>
            <option value="project">Project page</option>
            <option value="admin">Admin settings</option>
          </select>
        </label>
        <label>Theme
          <select value={s.theme} onChange={(e) => set('theme', e.target.value as Theme)}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label>Viewer
          <select value={s.viewer} onChange={(e) => set('viewer', e.target.value as PreviewViewer)}>
            {(Object.keys(VIEWERS) as PreviewViewer[]).map((k) => <option key={k} value={k}>{VIEWERS[k].label}</option>)}
          </select>
        </label>
        {s.module === 'panel' && (
          <label>Item
            <select value={s.item} onChange={(e) => set('item', e.target.value)}>
              {PREVIEW_ITEMS.map((k) => <option key={k} value={k}>{k} {store.summary(k)}</option>)}
            </select>
          </label>
        )}
        <label>Jira check
          <select value={s.scenario} onChange={(e) => set('scenario', e.target.value as PreviewScenario)}>
            {(Object.keys(SCENARIOS) as PreviewScenario[]).map((k) => <option key={k} value={k}>{SCENARIOS[k]}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => { store.reset(); setEpoch((e) => e + 1); }}>Reset sample data</button>
        <span className="note-text">Runs the real Unlatch engine in your browser. Jira’s answers are simulated; nothing here is a live Jira site.</span>
      </div>

      <div className="stage">
        {s.module === 'panel' ? (
          <div className="jira-side">
            <div className="jira-head">
              <Logo size={16} dark={s.theme === 'dark'} />
              <span>Unlatch</span>
              <span className="item-meta">{s.item}{issue ? ` · ${store.summary(s.item)}` : ''}</span>
            </div>
            <App key={`${epoch}-${s.item}`} api={previewApi} host={host} ctx={ctx} />
          </div>
        ) : (
          <div className={`stage-page${s.module === 'admin' ? ' admin' : ''}`}>
            <App key={`${epoch}-${s.module}`} api={previewApi} host={host} ctx={ctx} />
          </div>
        )}
      </div>
      {toast && <div className="preview-toast" role="status">{toast}</div>}
    </div>
  );
}

export async function startPreview(root: Root) {
  const s = fromUrl();
  store.viewer = s.viewer;
  store.scenario = s.scenario;
  await setGlobalTheme({ light: 'light', dark: 'dark', colorMode: s.theme, spacing: 'spacing', typography: 'typography' });
  root.render(<Shell />);
}
