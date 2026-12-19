// Builds, checks or removes the practice project on a real site with the same code the app
// runs (src/jira/practice.ts), using an API token instead of Forge. It tests the REST calls
// before the app is deployed.
//
//   JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_API_TOKEN=... \
//   npm run practice:live -- build | status | remove
//
// The record of what was made is kept in eval/live-output/practice-record.json (not
// committed). Remove with this script what this script built: the app's own Create and
// Remove buttons keep a separate record in Forge storage.
// Differences from the app: here every call runs as the token's owner, who must be a Jira
// admin; in the app, set-up calls run as the app.

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PracticeProject, type PracticeRecord } from '../src/jira/practice';
import { basicJira } from './jira-basic';

const DIR = join(__dirname, 'live-output');
const FILE = join(DIR, 'practice-record.json');
const store = {
  async get(): Promise<PracticeRecord | undefined> {
    return existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : undefined;
  },
  async set(r: PracticeRecord | undefined) {
    mkdirSync(DIR, { recursive: true });
    if (r) writeFileSync(FILE, JSON.stringify(r, null, 2));
    else if (existsSync(FILE)) unlinkSync(FILE);
  },
};

const cmd = process.argv[2];
if (!['build', 'status', 'remove'].includes(cmd ?? '')) {
  console.error('Usage: npm run practice:live -- build | status | remove');
  process.exit(2);
}
const { site, call, jira } = basicJira();
const pp = new PracticeProject(jira, store);
const ms = (t: number) => `${Math.round(performance.now() - t)} ms`;

(async () => {
  try {
    if (cmd === 'build') {
      const me = (await call('/rest/api/3/myself')).body;
      if (!me?.accountId) throw new Error('The token didn\'t authenticate (GET /myself failed).');
      for (const step of PracticeProject.STEPS) {
        const t = performance.now();
        const rec = await pp.step(step, me.accountId);
        console.log(`${step}: done in ${ms(t)}`);
        if (step === 'setup') console.log(`  roles ${rec.roleId}, ${rec.legalRoleId}; workflows ${rec.workflowIds.join(', ')}; scheme ${rec.workflowSchemeId}; new statuses ${rec.createdStatusIds.length}; reporter rule ${rec.reporterRule ? 'accepted' : 'refused, built without it'}`);
        if (step === 'project') console.log(`  project ${rec.projectKey} (${rec.projectId})`);
        if (step === 'items') console.log(`  items ${rec.issueKeys.join(', ')}`);
      }
      const rec = await store.get();
      console.log(`\nBuilt: ${site}/browse/${rec?.projectKey}\nNext: npm run eval:live -- --projects ${rec?.projectKey}`);
    } else if (cmd === 'status') {
      const s = await pp.status();
      console.log(JSON.stringify({ exists: s.exists, partial: s.partial ?? false, record: s.record }, null, 2));
    } else {
      const t = performance.now();
      await pp.remove();
      console.log(`Removed in ${ms(t)}. Check in Jira that the project, both workflows, the scheme, both roles and the new statuses are gone.`);
    }
  } catch (err: any) {
    // The record is saved after every step, so "build" can be rerun to resume, or "remove" run to clean up.
    console.error(`Failed: ${err?.message ?? err}`);
    console.error('What was made so far is in eval/live-output/practice-record.json. Rerun "build" to resume, or "remove" to clean up.');
    process.exit(1);
  }
})();
