// Validates manifest.yml against the Forge manifest schema offline (forge lint needs a login).
const { validate } = require('@forge/manifest');

validate(false, 'manifest.yml').then((r) => {
  for (const e of r.errors ?? []) console.log(`${e.level}: ${e.message}`);
  console.log(r.success ? 'manifest.yml is valid' : 'manifest.yml has errors');
  process.exit(r.success ? 0 : 1);
});
