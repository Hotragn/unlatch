// Checks a request against Jira's published OpenAPI spec, when .cache/jira-openapi.json is
// there (`npm run fetch:spec`). The operation must exist and not be deprecated, query
// parameters must be documented, and the JSON body must match the request schema.
// Without the spec file every check passes, so plain `npm test` needs no network.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

/* eslint-disable @typescript-eslint/no-explicit-any */

const file = join(__dirname, '..', '..', '.cache', 'jira-openapi.json');
const spec: any = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
export const contractEnabled = Boolean(spec);

const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
if (spec) ajv.addSchema({ $id: 'jira', components: spec.components });
const ops: { re: RegExp; tpl: string; item: any }[] = spec
  ? Object.entries<any>(spec.paths).map(([tpl, item]) => ({ tpl, item, re: new RegExp('^' + tpl.replace(/\{[^}]+\}/g, '[^/]+') + '$') }))
  : [];
const compiled = new Map<string, any>();

/** Every operation checked so far, as "METHOD /template". */
export const checkedOperations = new Set<string>();
const problems: string[] = [];

export function checkRequest(method: string, path: string, body: unknown): void {
  if (!spec) return;
  const [pth, query] = path.split('?');
  const m = method.toLowerCase();
  const hit = ops.find((o) => o.re.test(pth) && o.item[m]);
  if (!hit) { problems.push(`${method} ${pth}: no such operation in the Jira REST v3 spec`); return; }
  const op = hit.item[m];
  const tag = `${method} ${hit.tpl}`;
  checkedOperations.add(tag);
  if (op.deprecated) problems.push(`${tag}: deprecated`);
  if (query) {
    const names = new Set((op.parameters ?? []).map((x: any) => x.name));
    for (const k of new URLSearchParams(query).keys()) if (!names.has(k)) problems.push(`${tag}: undocumented query parameter "${k}"`);
  }
  const schema = op.requestBody?.content?.['application/json']?.schema;
  if (body === undefined) return;
  if (!schema) { problems.push(`${tag}: sends a body, but none is documented`); return; }
  let validate = compiled.get(tag);
  if (!validate) {
    validate = ajv.compile(JSON.parse(JSON.stringify(schema).replace(/"#\/components/g, '"jira#/components')));
    compiled.set(tag, validate);
  }
  if (!validate(body)) {
    problems.push(`${tag}: body doesn't match the spec: ` + validate.errors.slice(0, 5).map((e: any) => `${e.instancePath || '/'} ${e.message}`).join('; '));
  }
}

/** Returns the problems found since the last call, and clears them. */
export function takeContractProblems(): string[] {
  return problems.splice(0);
}
