// A Jira client for the live scripts: Basic auth with an API token read from the environment.
// The token is never printed or written. With Basic auth there is one identity, so "as app"
// and "as user" are the same person (the token's owner).

import type { Requester } from '../src/jira/gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */

export function basicJira(): { site: string; call: Requester['asApp']; jira: Requester } {
  const site = process.env.JIRA_SITE?.replace(/\/$/, '');
  const email = process.env.JIRA_EMAIL;
  const token = process.env.JIRA_API_TOKEN;
  if (!site || !email || !token) {
    console.error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN.');
    process.exit(2);
  }
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const call = async (path: string, init?: { method?: string; body?: unknown }) => {
    const res = await fetch(site + path, {
      method: init?.method ?? 'GET',
      headers: { Authorization: auth, Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let body: unknown;
    try { body = text ? JSON.parse(text) : undefined; } catch { body = { errorMessages: [text.slice(0, 200)] }; }
    return { status: res.status, body: body as any };
  };
  return { site, call, jira: { asUser: call, asApp: call } };
}
