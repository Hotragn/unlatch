// Takes the README screenshots from the local preview (sample data, simulated Jira answers).
// Needs: npm i --no-save playwright-core, a Chrome at /usr/bin/google-chrome, and
// npx vite --port 4318 --host 127.0.0.1 running in static/app. Usage: node scripts/screenshots.mjs <outdir> [names]
import { chromium } from 'playwright-core';
const base = 'http://127.0.0.1:4318/?preview';
const out = process.argv[2] || 'shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
async function shot(name, query, { width = 1200, height = 1200, act, selector } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: query.includes('theme=dark') ? 'dark' : 'light' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`${base}&delay=0&${query}`);
  await page.waitForTimeout(900);
  if (act) await act(page);
  await page.waitForTimeout(500);
  const el = selector ? page.locator(selector).first() : null;
  if (el) await el.screenshot({ path: `${out}/${name}.png` });
  else await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  await ctx.close();
}
const which = process.argv[3] || 'all';
const list = {
  'panel-light': ['module=panel&theme=light&viewer=priya&item=PUR-12', { selector: '.jira-side', act: async (p) => { await p.getByRole('button', { name: 'Why: Approve' }).click(); } }],
  'panel-dark': ['module=panel&theme=dark&viewer=sam&item=PUR-9', { selector: '.jira-side', act: async (p) => { await p.getByRole('button', { name: 'Fill 2 fields' }).click(); await p.waitForTimeout(500); } }],
  'panel-subtasks-light': ['module=panel&theme=light&viewer=priya&item=PUR-7', { selector: '.jira-side' }],
  'panel-fill-light': ['module=panel&theme=light&viewer=priya&item=PUR-16', { selector: '.jira-side', act: async (p) => { await p.getByRole('button', { name: 'Fill Amount' }).click(); await p.waitForTimeout(300); await p.locator('input').first().fill('1840'); } }],
  'panel-moved-light': ['module=panel&theme=light&viewer=priya&item=PUR-16', { selector: '.jira-side', act: async (p) => { await p.getByRole('button', { name: 'Fill Amount' }).click(); await p.waitForTimeout(300); await p.locator('input').first().fill('1840'); await p.getByRole('button', { name: /Save and/ }).click(); await p.waitForTimeout(1500); } }],
  'panel-no-oracle-dark': ['module=panel&theme=dark&viewer=priya&item=PUR-12&scenario=no-oracle', { selector: '.jira-side' }],
  'panel-disagrees-light': ['module=panel&theme=light&viewer=priya&item=PUR-12&scenario=disagrees', { selector: '.jira-side' }],
  'panel-error-light': ['module=panel&theme=light&scenario=error', { selector: '.jira-side' }],
  'panel-loading-dark': ['module=panel&theme=dark&scenario=loading', { selector: '.jira-side' }],
  'panel-empty-light': ['module=panel&theme=light&item=PUR-3', { selector: '.jira-side' }],
  'project-light': ['module=project&theme=light', { width: 1280, height: 1000, act: async (p) => {
    await p.locator('#seeas-person').click(); await p.keyboard.type('Dana'); await p.waitForTimeout(700); await p.keyboard.press('Enter');
    await p.locator('#seeas-key').fill('PUR-12'); await p.getByRole('button', { name: 'Show moves' }).click(); await p.waitForTimeout(800);
  } }],
  'project-dark': ['module=project&theme=dark', { width: 1280, height: 1000 }],
  'admin-light': ['module=admin&theme=light', { width: 1000, height: 900 }],
  'admin-dark': ['module=admin&theme=dark', { width: 1000, height: 900 }],
};
for (const [name, [q, o]] of Object.entries(list)) {
  if (which !== 'all' && !which.split(',').includes(name)) continue;
  try { await shot(name, q, o); console.log('ok', name); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); }
}
await browser.close();
console.log('console errors:', errors.length ? '\n' + errors.join('\n') : 'none');
