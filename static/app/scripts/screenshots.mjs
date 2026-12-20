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
// Items are the practice project's (see src/fixtures/practice.ts), the same ones
// "Create practice project" makes in Jira.
const fillDue = async (p) => {
  await p.getByRole('button', { name: 'Fill Due date' }).click(); await p.waitForTimeout(300);
  const input = p.locator('.field-stack input[role="combobox"]').first();
  await input.click(); await p.keyboard.type('1/15/2027'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
};
const list = {
  'panel-light': ['module=panel&theme=light&viewer=priya&item=UNLP-1', { selector: '.jira-side', act: async (p) => { await p.getByRole('button', { name: 'Why: Legal sign-off' }).click(); } }],
  'panel-dark': ['module=panel&theme=dark&viewer=sam&item=UNLP-7', { selector: '.jira-side', act: async (p) => { await p.getByRole('button', { name: 'Why: Withdraw' }).click(); } }],
  'panel-subtasks-light': ['module=panel&theme=light&viewer=priya&item=UNLP-2', { selector: '.jira-side' }],
  'panel-fill-light': ['module=panel&theme=light&viewer=priya&item=UNLP-7', { selector: '.jira-side', act: fillDue }],
  'panel-moved-light': ['module=panel&theme=light&viewer=priya&item=UNLP-7', { selector: '.jira-side', act: async (p) => { await fillDue(p); await p.getByRole('button', { name: /Save and/ }).click(); await p.waitForTimeout(1500); } }],
  'panel-open-light': ['module=panel&theme=light&viewer=priya&item=UNLP-6', { selector: '.jira-side' }],
  'panel-no-oracle-dark': ['module=panel&theme=dark&viewer=priya&item=UNLP-1&scenario=no-oracle', { selector: '.jira-side' }],
  'panel-disagrees-light': ['module=panel&theme=light&viewer=priya&item=UNLP-1&scenario=disagrees', { selector: '.jira-side' }],
  'panel-error-light': ['module=panel&theme=light&scenario=error', { selector: '.jira-side' }],
  'panel-loading-dark': ['module=panel&theme=dark&scenario=loading', { selector: '.jira-side' }],
  'project-light': ['module=project&theme=light&viewer=alex', { width: 1280, height: 1000, act: async (p) => {
    await p.locator('#seeas-person').click(); await p.keyboard.type('Dana'); await p.waitForTimeout(700); await p.keyboard.press('Enter');
    await p.locator('#seeas-key').fill('UNLP-1'); await p.getByRole('button', { name: 'Show moves' }).click(); await p.waitForTimeout(800);
  } }],
  'project-dark': ['module=project&theme=dark&viewer=alex', { width: 1280, height: 1000 }],
  'admin-light': ['module=admin&theme=light&viewer=alex', { width: 1000, height: 900 }],
  'admin-dark': ['module=admin&theme=dark&viewer=alex', { width: 1000, height: 900 }],
  // Before the practice project exists: what a judge sees first, with the consent line.
  'admin-create-light': ['module=admin&theme=light&viewer=alex', { width: 1000, height: 900, selector: '.card.practice', act: async (p) => {
    await p.getByRole('button', { name: 'Remove it' }).click(); await p.waitForTimeout(300);
    await p.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await p.getByRole('button', { name: 'Create practice project' }).waitFor({ timeout: 15000 });
  } }],
};
for (const [name, [q, o]] of Object.entries(list)) {
  if (which !== 'all' && !which.split(',').includes(name)) continue;
  try { await shot(name, q, o); console.log('ok', name); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); }
}
await browser.close();
console.log('console errors:', errors.length ? '\n' + errors.join('\n') : 'none');
