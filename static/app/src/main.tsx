import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);

/** Inside a Forge iframe the host injects window.__bridge. Anywhere else, or with ?preview, run the preview. */
function inForge(): boolean {
  const forced = new URLSearchParams(location.search).has('preview');
  const bridge = (globalThis as { __bridge?: { callBridge?: unknown } }).__bridge;
  return !forced && !!bridge?.callBridge;
}

async function start() {
  if (inForge()) {
    const [{ forgeApi, forgeHost, readForgeContext, enableForgeTheme }, { App }] = await Promise.all([
      import('./api/forge'),
      import('./App'),
    ]);
    await enableForgeTheme();
    const ctx = await readForgeContext();
    root.render(<StrictMode><App api={forgeApi} host={forgeHost} ctx={ctx} /></StrictMode>);
    return;
  }
  // The preview chunk carries the engine and sample data; Jira never loads it.
  const { startPreview } = await import('./preview/PreviewShell');
  await startPreview(root);
}

start();
