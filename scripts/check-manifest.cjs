// Validates manifest.yml against the Forge manifest schema offline (forge lint needs a login).
// The published schema in @forge/manifest 13.11.0 doesn't list app.rovo yet, but forge lint and
// forge deploy accept it (checked on 2026-12-21) and Atlassian requires it for rovo:skill apps
// from 2027-01-05. So that one error is reported as a note, not a failure.
const { validate } = require('@forge/manifest');

const KNOWN = /app should NOT have additional property 'rovo'/;

validate(false, 'manifest.yml').then((r) => {
  const errors = (r.errors ?? []).filter((e) => !KNOWN.test(e.message));
  for (const e of r.errors ?? []) {
    if (KNOWN.test(e.message)) console.log('note: app.rovo is newer than the offline schema; forge lint accepts it');
    else console.log(`${e.level}: ${e.message}`);
  }
  const ok = errors.length === 0;
  console.log(ok ? 'manifest.yml is valid' : 'manifest.yml has errors');
  process.exit(ok ? 0 : 1);
});
