// Measures every colour pair Unlatch uses, in light and dark, from tokens.css.
// Usage: node contrast-check.mjs            (prints a table, exit 1 on any failure)
//        node contrast-check.mjs --md       (prints the markdown used in contrast.md)
// Translucent ADS backgrounds (hover, pressed, neutral) are composited over the
// layer beneath them before measuring, as the browser does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function block(selectorStart) {
  const i = css.indexOf(selectorStart);
  const open = css.indexOf('{', i);
  const close = css.indexOf('}', open);
  const vars = {};
  for (const m of css.slice(open + 1, close).matchAll(/--(ul-[\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}
const raw = { light: block(':root,\nhtml[data-color-mode="light"]'), dark: block('html[data-color-mode="dark"]') };

function resolve(mode, name) {
  let v = raw[mode][name];
  if (v === undefined) throw new Error(`${mode}: --${name} not defined`);
  for (let guard = 0; guard < 5; guard++) {
    const ds = v.match(/^var\(--ds-[\w-]+,\s*(#[0-9A-Fa-f]{3,8})\)$/);
    if (ds) return ds[1].toUpperCase();
    const ul = v.match(/^var\(--(ul-[\w-]+)\)$/);
    if (ul) { v = raw[mode][ul[1]] ?? raw.light[ul[1]]; continue; }
    if (/^#[0-9A-Fa-f]{3,8}$/.test(v)) return v.toUpperCase();
    throw new Error(`${mode}: cannot resolve --${name} = ${v}`);
  }
  throw new Error(`loop resolving ${name}`);
}

const rgba = (h) => {
  h = h.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1);
};
const toHex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
const over = (top, under) => {
  const [r, g, b, a] = rgba(top), [R, G, B] = rgba(under);
  return toHex([r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)]);
};
const lum = (h) => {
  const f = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgba(h);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// A colour reference is a token name (ul-*) or a literal hex.
const col = (mode, ref) => (ref.startsWith('#') ? ref : resolve(mode, ref));
// bg is a list of layers, bottom first; translucent layers are composited.
const flatten = (mode, layers) => layers.map((l) => col(mode, l)).reduce((acc, c) => (acc ? over(c, acc) : over(c, '#000000')));

const T = 'text', M = 'mark';
const states = ['available', 'hidden', 'submit', 'unknown'];
const pairs = [];
const add = (group, label, fg, bg, kind = T, modes = ['light', 'dark']) => pairs.push({ group, label, fg, bg, kind, modes });

// Panel chrome and body text
add('Panel text', 'Body text on panel', 'ul-text', ['ul-surface']);
add('Panel text', 'Secondary text on panel', 'ul-text-subtle', ['ul-surface']);
add('Panel text', 'Meta text (time, "Computed from your rules") on panel', 'ul-text-subtlest', ['ul-surface']);
add('Panel text', 'Link on panel', 'ul-link', ['ul-surface']);
add('Panel text', 'Body text on sunken area (strip, empty state)', 'ul-text', ['ul-surface-sunken']);
add('Panel text', 'Secondary text on sunken area', 'ul-text-subtle', ['ul-surface-sunken']);
add('Panel text', 'Inert row text (another move in flight)', 'ul-text-inert', ['ul-surface']);

// Door rows: default, hover, pressed, selected/expanded header (tint), tint hover
for (const s of states) {
  const g = `Door row: ${s}`;
  add(g, 'State line on panel (default)', `ul-${s}`, ['ul-surface']);
  add(g, 'State line on hover', `ul-${s}`, ['ul-surface', 'ul-hover']);
  add(g, 'State line on pressed', `ul-${s}`, ['ul-surface', 'ul-pressed']);
  add(g, 'State line on selected/expanded header', `ul-${s}`, [`ul-${s}-tint`]);
  add(g, 'State line on selected header, hovered', `ul-${s}`, [`ul-${s}-tint`, 'ul-hover']);
  add(g, 'Move name on selected/expanded header', 'ul-text', [`ul-${s}-tint`]);
  add(g, 'Move name on selected header, hovered', 'ul-text', [`ul-${s}-tint`, 'ul-hover']);
  add(g, 'Secondary text on selected header', 'ul-text-subtle', [`ul-${s}-tint`]);
  add(g, 'Secondary text on selected header, hovered', 'ul-text-subtle', [`ul-${s}-tint`, 'ul-hover']);
  add(g, 'Door glyph on panel', `ul-${s}`, ['ul-surface'], M);
  add(g, 'Door glyph on sunken strip', `ul-${s}`, ['ul-surface-sunken'], M);
  add(g, 'Door glyph on strip, hovered', `ul-${s}`, ['ul-surface-sunken', 'ul-hover'], M);
  add(g, 'Door glyph on selected header', `ul-${s}`, [`ul-${s}-tint`], M);
  add(g, 'Selected left bar against panel', `ul-${s}`, ['ul-surface'], M);
  add(g, 'Focus ring on selected header', 'ul-focus', [`ul-${s}-tint`], M);
}

// Controls (ADS components, measured as they render on our surfaces)
add('Controls', 'Default button label (neutral bg)', 'ul-text-subtle', ['ul-surface', 'ul-neutral']);
add('Controls', 'Default button label, hovered', 'ul-text-subtle', ['ul-surface', 'ul-pressed']);
add('Controls', 'Subtle button label, hovered', 'ul-text-subtle', ['ul-surface', 'ul-hover']);
add('Controls', 'Primary button label', 'ul-text-inverse', ['ul-brand-bold']);
add('Controls', 'Primary button label, hovered', 'ul-text-inverse', ['ul-brand-bold-hovered']);
add('Controls', 'Input text', 'ul-text', ['ul-input']);
add('Controls', 'Input text, hovered', 'ul-text', ['ul-input-hovered']);
add('Controls', 'Input placeholder', 'ul-text-subtlest', ['ul-input']);
add('Controls', 'Input border against panel', 'ul-border-input', ['ul-surface'], M);
add('Controls', 'Focus ring against panel', 'ul-focus', ['ul-surface'], M);
add('Controls', 'Focus ring against sunken strip', 'ul-focus', ['ul-surface-sunken'], M);
add('Controls', 'Selected item text (See as, nav)', 'ul-text-selected', ['ul-selected']);
add('Controls', 'Selected item text, hovered (switches to body text)', 'ul-text', ['ul-selected-hovered']);
add('Controls', 'Current status chip text (neutral)', 'ul-text', ['ul-surface-sunken', 'ul-neutral']);
add('Controls', 'Status lozenge: in progress', 'ul-text-information', ['ul-surface-sunken', 'ul-information']);
add('Controls', 'Status lozenge: to do (on panel)', 'ul-text-accent-gray', ['ul-surface', 'ul-neutral']);
add('Controls', 'Status lozenge: done (on panel)', 'ul-text-success', ['ul-success']);
add('Controls', 'Door label on selected door in strip', 'ul-text', ['ul-available-tint']);
add('Controls', '"Verified by Jira" in strip caption (sunken)', 'ul-text-subtlest', ['ul-surface-sunken']);
add('Messages', '"Jira disagrees" badge on hovered row', 'ul-text-warning', ['ul-surface', 'ul-hover']);
add('Controls', 'Strip caption on sunken strip', 'ul-text-subtle', ['ul-surface-sunken']);
add('Controls', 'Strip floor line against sunken strip', 'ul-border-bold', ['ul-surface-sunken'], M);
add('Controls', 'Chevron / icon on panel', 'ul-icon-subtle', ['ul-surface'], M);
add('Controls', 'Chevron / icon on hover', 'ul-icon-subtle', ['ul-surface', 'ul-hover'], M);

// Messages and badges
add('Messages', 'Text on error message', 'ul-text', ['ul-danger']);
add('Messages', 'Error heading', 'ul-text-danger', ['ul-danger']);
add('Messages', 'Danger text on panel (field error)', 'ul-text-danger', ['ul-surface']);
add('Messages', 'Text on warning message', 'ul-text', ['ul-warning']);
add('Messages', '"Jira disagrees" badge on panel', 'ul-text-warning', ['ul-surface']);
add('Messages', 'Practice lozenge text', 'ul-text', ['ul-warning']);
add('Messages', 'Text on information message', 'ul-text', ['ul-information']);
add('Messages', 'Link on information message', 'ul-link', ['ul-information']);
add('Messages', 'Error icon on error message', 'ul-text-danger', ['ul-danger'], M);
add('Messages', 'Subtle button label on error message', 'ul-text-subtle', ['ul-danger']);
add('Messages', 'Info icon on information message', 'ul-text-information', ['ul-information'], M);
add('Messages', 'Success flag text (after a move)', 'ul-text', ['ul-available-tint']);
add('Messages', 'Success flag check icon', 'ul-available', ['ul-available-tint'], M);
add('Messages', 'Empty-state door on sunken circle', 'ul-text-subtle', ['ul-surface-sunken'], M);
add('Messages', 'Spinner arc against panel', 'ul-text-subtle', ['ul-surface'], M);
add('Controls', 'Avatar initials (See as)', 'ul-text', ['ul-input', 'ul-neutral']);
add('Controls', 'Radio, checked, against card', 'ul-brand-bold', ['ul-surface'], M);
add('Controls', 'Radio, unchecked ring, against card', 'ul-border-input', ['ul-surface'], M);
add('Controls', 'Radio help text, hovered option', 'ul-text-subtle', ['ul-surface', 'ul-hover']);
add('Controls', 'Required asterisk', 'ul-text-danger', ['ul-surface']);
add('Controls', 'Rule met/not met icons', 'ul-available', ['ul-surface'], M);
add('Controls', 'Rule not met icon', 'ul-hidden', ['ul-surface'], M);
add('Messages', 'Skeleton block against panel (decorative, not measured as a mark)', 'ul-skeleton', ['ul-surface'], 'info');

// Project page audit table
add('Audit table', 'Row text, hovered', 'ul-text', ['ul-surface', 'ul-hover']);
add('Audit table', 'Item link, hovered row', 'ul-link', ['ul-surface', 'ul-hover']);
add('Audit table', 'Secondary text, hovered row', 'ul-text-subtle', ['ul-surface', 'ul-hover']);
add('Audit table', 'Stuck count (metric) on panel', 'ul-text', ['ul-surface']);

// Brand marks (literal hex from the SVGs)
add('Brand mark', 'logo.svg: cream catch/pivot on pine tile', '#F6F0E2', ['#1E4D43'], M, ['light']);
add('Brand mark', 'logo.svg: brass bar on pine tile', '#E2AE48', ['#1E4D43'], M, ['light']);
add('Brand mark', 'logo.svg: pine tile against light panel', '#1E4D43', ['ul-surface'], M, ['light']);
add('Brand mark', 'logo-dark.svg: pine catch/pivot on cream tile', '#1E4D43', ['#EFE6D2'], M, ['dark']);
add('Brand mark', 'logo-dark.svg: deep brass bar on cream tile', '#94600F', ['#EFE6D2'], M, ['dark']);
add('Brand mark', 'logo-dark.svg: cream tile against dark panel', '#EFE6D2', ['ul-surface'], M, ['dark']);
add('Brand mark', 'icon-agent.svg: pine latch on brass', '#1E4D43', ['#E2AE48'], M);
add('Brand mark', 'icon-agent.svg: brass square against panel', '#E2AE48', ['ul-surface'], M, ['dark']);

const need = { text: 4.5, mark: 3, info: 0 };
const rows = [];
for (const p of pairs) {
  for (const mode of p.modes) {
    const fg = col(mode, p.fg);
    const bg = flatten(mode, p.bg);
    const fgFlat = rgba(fg)[3] < 1 ? over(fg, bg) : fg;
    const r = ratio(fgFlat, bg);
    rows.push({ ...p, mode, fgHex: fgFlat, bgHex: bg, r, pass: r >= need[p.kind] });
  }
}

const failures = rows.filter((r) => !r.pass);
if (process.argv.includes('--md')) {
  let group = '';
  for (const r of rows) {
    if (r.group !== group) {
      group = r.group;
      console.log(`\n### ${group}\n\n| Pair | Mode | Foreground | Background | Ratio | Needs | Result |\n|---|---|---|---|---|---|---|`);
    }
    const needs = r.kind === 'info' ? 'n/a' : `${need[r.kind]}:1`;
    const res = r.kind === 'info' ? 'decorative' : r.pass ? 'pass' : '**FAIL**';
    console.log(`| ${r.label} | ${r.mode} | \`${r.fg}\` ${r.fgHex} | ${r.bg.join(' + ')} = ${r.bgHex} | ${r.r.toFixed(2)}:1 | ${needs} | ${res} |`);
  }
  const measured = rows.filter((r) => r.kind !== 'info');
  console.log(`\n${measured.length} pairs measured, ${failures.length} failures.`);
} else {
  for (const r of rows) console.log(`${r.pass ? 'ok  ' : 'FAIL'} ${r.r.toFixed(2).padStart(6)}  ${r.mode.padEnd(5)} ${r.group} / ${r.label}  (${r.fgHex} on ${r.bgHex})`);
  console.log(`\n${rows.length} rows, ${failures.length} failures`);
}
process.exit(failures.length ? 1 : 0);
