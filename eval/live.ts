// Live evaluation against a real Jira Cloud site.
// For every open work item in the given projects, compute each move from the rules alone,
// then ask Jira's own transitions endpoint (includeUnavailableTransitions=true) and compare.
// Runs as one person (the API token's owner), so it measures that person's view only.
//
//   JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=... \
//   npm run eval:live -- --projects UNLP,PUR [--max 200]
//
// The token is read from the environment and never printed or written.

import { mkdirSync, writeFileSync } from 'node:fs';
import { JiraGateway, type Requester } from '../src/jira/gateway';

const site = process.env.JIRA_SITE?.replace(/\/$/, '');
const email = process.env.JIRA_EMAIL;
const token = process.env.JIRA_API_TOKEN;
if (!site || !email || !token) {
  console.error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN.');
  process.exit(2);
}
const args = process.argv.slice(2);
const projects = (args[args.indexOf('--projects') + 1] ?? '').split(',').filter(Boolean);
const max = Number(args[args.indexOf('--max') + 1]) || 200;
if (!projects.length) { console.error('Pass --projects KEY1,KEY2'); process.exit(2); }

const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
async function call(path: string, init?: { method?: string; body?: unknown }) {
  const res = await fetch(site + path, {
    method: init?.method ?? 'GET',
    headers: { Authorization: auth, Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = { errorMessages: [text.slice(0, 200)] }; }
  return { status: res.status, body: body as any };
}
// With basic auth there is one identity, so "as app" and "as user" are the same person.
const jira: Requester = { asUser: call, asApp: call };

(async () => {
  const me = (await call('/rest/api/3/myself')).body;
  const gw = new JiraGateway(jira);
  const rows: any[] = [];
  const counts = { items: 0, moves: 0, compared: 0, agree: 0, engineUnknown: 0, disagree: 0, errors: 0 };
  for (const key of projects) {
    const search = await call('/rest/api/3/search/jql', { method: 'POST', body: { jql: `project = "${key}" AND statusCategory != Done ORDER BY key`, fields: ['status'], maxResults: max } });
    for (const it of search.body?.issues ?? []) {
      counts.items++;
      try {
        const [v, oracle] = await Promise.all([
          gw.verdict({ issueKey: it.key, accountId: me.accountId, settings: { showNames: false }, skipOracle: true }),
          gw.oracle(it.key),
        ]);
        const byId = new Map((oracle ?? []).map((o) => [o.id, o]));
        for (const m of v.moves) {
          counts.moves++;
          const o = byId.get(m.transitionId);
          if (!o) continue;
          if (m.state === 'unknown') { counts.engineUnknown++; continue; }
          counts.compared++;
          const engineVisible = m.state !== 'hidden';
          const same = engineVisible === o.isAvailable;
          if (same) counts.agree++; else counts.disagree++;
          rows.push({ issue: it.key, move: m.name, engine: m.state, jiraAvailable: o.isAvailable, agree: same, rules: m.reasons.map((r) => r.ruleKey) });
        }
      } catch (err) {
        counts.errors++;
        rows.push({ issue: it.key, error: String((err as Error).message) });
      }
    }
  }
  const report = {
    site: new URL(site).hostname.replace(/^[^.]+/, '<site>'),
    ranAt: new Date().toISOString(),
    projects,
    ...counts,
    agreementPct: counts.compared ? +(100 * counts.agree / counts.compared).toFixed(2) : null,
    disagreements: rows.filter((r) => r.agree === false || r.error),
  };
  mkdirSync('eval/results', { recursive: true });
  writeFileSync('eval/results/live.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ...report, disagreements: report.disagreements.length }, null, 2));
})();
