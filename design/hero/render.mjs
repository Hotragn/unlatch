// Renders design/hero/hero.html to docs/screenshots/hero.png (1600x1000 at 2x).
// Needs playwright-core and /usr/bin/google-chrome. Usage: node design/hero/render.mjs
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const p = await (await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })).newPage();
await p.goto(`file://${here}hero.html`);
await p.waitForTimeout(800);
await p.screenshot({ path: `${here}../../docs/screenshots/hero.png` });
await b.close();
console.log('wrote docs/screenshots/hero.png');
