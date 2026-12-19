// Downloads Jira Cloud's published REST v3 OpenAPI spec into .cache/ (not committed), so
// `npm run test:contract` can check every request the tests make against it.
import { mkdirSync, writeFileSync } from 'node:fs';

const URL = 'https://developer.atlassian.com/cloud/jira/platform/swagger-v3.v3.json';
const res = await fetch(URL);
if (!res.ok) { console.error(`Couldn't download the spec: HTTP ${res.status}`); process.exit(1); }
const spec = await res.json();
mkdirSync(new globalThis.URL('../.cache/', import.meta.url), { recursive: true });
writeFileSync(new globalThis.URL('../.cache/jira-openapi.json', import.meta.url), JSON.stringify(spec));
console.log(`Saved Jira REST v3 spec ${spec.info?.version} (${Object.keys(spec.paths).length} paths) to .cache/jira-openapi.json`);
