import { describe, expect, it } from 'vitest';
import { evaluateIssue } from '@engine/evaluate';
import { F, PEOPLE, ROLE, S, issue, purchaseDirectory, purchaseWorkflow, viewer } from '@fixtures/purchase';
import type { IssueVerdict, MoveVerdict } from '@engine/types';
import {
  askAudiences, blockingItems, boldNames, captionText, doorKind, fieldFixes, rowRank, ruleLine, saveAndLabel, sortMoves, stateLine, subtaskHelper, targetSuffix,
} from '../src/lib/rows';
import { jiraSays, moveLabel, stripLabel } from '../src/lib/labels';
import { inputKind, savedSentence, shapeValue } from '../src/lib/fieldValue';
import { plainCause } from '../src/lib/errors';
import { ago } from '../src/lib/time';

const priya = viewer(PEOPLE.priya, [ROLE.members]);
const sam = viewer(PEOPLE.sam, [ROLE.buyers, ROLE.members]);
const text = (l: { lead: string; body: { t: string }[] }) => `${l.lead} ${l.body.map((s) => s.t).join('')}`.trim();
const run = (statusId: string, v = priya, extra = {}, oracle?: Parameters<typeof evaluateIssue>[0]['oracle']) =>
  evaluateIssue({ workflow: purchaseWorkflow, issue: issue(statusId, extra), viewer: v, directory: purchaseDirectory, oracle });
const byName = (v: IssueVerdict, name: string) => v.moves.find((m) => m.name === name)!;

describe('row order', () => {
  it('puts open moves first, then fixable, then ask, then can\'t check', () => {
    const v = run(S.approved, sam);
    // Sam at Approved: Send to supplier (fill fields), Archive to ledger (another app), Withdraw (ask reporter).
    expect(sortMoves(v.moves).map((m) => m.name)).toEqual(['Send to supplier', 'Withdraw', 'Archive to ledger']);
    expect(rowRank(byName(v, 'Send to supplier'))).toBe(1);
    expect(rowRank(byName(v, 'Withdraw'))).toBe(2);
    expect(rowRank(byName(v, 'Archive to ledger'))).toBe(3);
  });

  it('keeps workflow order inside a group', () => {
    const v = run(S.awaiting);
    expect(sortMoves(v.moves).map((m) => m.name)).toEqual(['Withdraw', 'Approve', 'Reject']);
  });

  it('ranks sub-task blocks as fixable by you', () => {
    const v = run(S.sent, priya, { children: [{ key: 'PUR-14', statusId: S.review, statusName: 'In review' }] });
    expect(rowRank(byName(v, 'Close'))).toBe(1);
    expect(blockingItems(byName(v, 'Close'))).toEqual([{ key: 'PUR-14', status: 'In review' }]);
  });
});

describe('state lines (copy from spec.md)', () => {
  it('names the role that can approve, in bold', () => {
    const m = byName(run(S.awaiting), 'Approve');
    const l = stateLine(m);
    expect(l.lead).toBe('Not available to you.');
    expect(l.body.find((s) => s.b)?.t).toBe('Finance approvers');
    expect(askAudiences(m).map((a) => a.name)).toEqual(['Finance approvers']);
  });

  it('says which empty field a validator needs', () => {
    const m = byName(run(S.review, priya, { fields: { summary: 'x' } }), 'Send for approval');
    expect(doorKind(m)).toBe('submit');
    expect(text(stateLine(m))).toBe('Checked when you submit. Needs Amount, which is empty.');
    expect(fieldFixes(m).map((f) => f.fieldName)).toEqual(['Amount']);
  });

  it('lists both fields when two validators fail for different reasons', () => {
    const m = byName(run(S.approved, sam), 'Send to supplier');
    expect(text(stateLine(m))).toBe('Checked when you submit. Needs Cost centre and PO number set the way this move expects.');
  });

  it('counts open sub-tasks', () => {
    const v = run(S.sent, priya, { children: [
      { key: 'PUR-14', statusId: S.review, statusName: 'In review' },
      { key: 'PUR-15', statusId: S.requested, statusName: 'Requested' },
    ] });
    expect(stateLine(byName(v, 'Close')).lead).toBe('Blocked by 2 open sub-tasks.');
    expect(subtaskHelper(2)).toBe('Finish both and this move opens.');
  });

  it('says another app added a rule it can\'t check', () => {
    expect(text(stateLine(byName(run(S.approved), 'Archive to ledger')))).toBe('Unlatch can’t check this rule. It was added by another app, so we don’t guess.');
  });

  it('uses Jira\'s answer when Jira disagrees', () => {
    const v = run(S.awaiting, priya, {}, [
      { id: '31', isAvailable: false }, { id: '32', isAvailable: false }, { id: '91', isAvailable: false },
    ]);
    const m = byName(v, 'Withdraw');
    expect(m.confidence).toBe('disagrees');
    expect(stateLine(m).lead).toBe('Jira hides this move from you.');
    expect(moveLabel(v, m).text).toBe('Jira disagrees');
  });

  it('bolds every audience name, longest match first', () => {
    expect(boldNames('Only the assignee or the Buyers role can make this move.', ['Buyers'])).toEqual([
      { t: 'Only the assignee or the ' }, { t: 'Buyers', b: true }, { t: ' role can make this move.' },
    ]);
  });
});

describe('honest labels', () => {
  it('shows Verified by Jira only when Jira confirmed every move', () => {
    const v = run(S.awaiting, priya, {}, [
      { id: '31', isAvailable: false }, { id: '32', isAvailable: false }, { id: '91', isAvailable: true },
    ]);
    expect(stripLabel(v)).toEqual({ kind: 'verified', text: 'Verified by Jira' });
    expect(jiraSays(v, byName(v, 'Approve'))).toBe('Jira also hides Approve from you');
  });

  it('marks exceptions when one move disagrees', () => {
    const v = run(S.awaiting, priya, {}, [
      { id: '31', isAvailable: false }, { id: '32', isAvailable: false }, { id: '91', isAvailable: false },
    ]);
    expect(stripLabel(v).text).toBe('Verified by Jira, except where marked');
  });

  it('says Computed from your rules with no oracle, and for See as', () => {
    expect(stripLabel(run(S.awaiting, priya, {}, null)).text).toBe('Computed from your rules');
    const seeAs = run(S.awaiting, { ...priya, seeAs: true }, {}, [{ id: '91', isAvailable: true }]);
    expect(stripLabel(seeAs).text).toBe('Computed from your rules');
    expect(moveLabel(seeAs, byName(seeAs, 'Withdraw')).text).toBe('Computed from your rules');
  });
});

describe('captions and buttons', () => {
  const fake = (states: MoveVerdict['state'][]): IssueVerdict => ({
    issueKey: 'PUR-1', status: { id: '1', name: 'A', category: 'new' }, workflowName: 'w',
    viewer: { accountId: 'a', displayName: 'A', seeAs: false }, oracle: 'used', computedAt: '',
    summary: { available: 0, blocked: 0, unknown: 0 },
    moves: states.map((state, i) => ({ transitionId: String(i), name: `M${i}`, toStatus: { id: 'x', name: 'X', category: 'done' }, state, confidence: 'verified', reasons: [] })),
  });
  it('words the caption', () => {
    expect(captionText(fake(['available', 'hidden', 'hidden', 'unknown', 'checked-on-submit']))).toBe('You can make 1 of 5 moves.');
    expect(captionText(fake(['available', 'available']))).toBe('You can make both moves.');
    expect(captionText(fake(['available', 'hidden']), 'Priya')).toBe('Priya can make 1 of 2 moves.');
  });
  it('builds "Save and ..." in sentence case', () => {
    expect(saveAndLabel('Get quotes')).toBe('Save and get quotes');
    expect(saveAndLabel('QA review')).toBe('Save and QA review');
  });
});

describe('fillField value shaping', () => {
  it('picks an input from the Jira schema type', () => {
    expect(inputKind('option')).toBe('select');
    expect(inputKind('array', 'option')).toBe('multiselect');
    expect(inputKind('array', 'string')).toBe('text');
    expect(inputKind('number')).toBe('number');
    expect(inputKind('user')).toBe('unsupported');
    expect(inputKind(undefined)).toBe('text');
  });
  it('shapes values the way Jira expects', () => {
    expect(shapeValue('Cost centre', { kind: 'select', option: { id: '1', value: 'FIN-204 Facilities' } })).toEqual({ ok: true, value: { id: '1' }, shown: 'FIN-204 Facilities' });
    expect(shapeValue('Amount', { kind: 'number', text: '1,840' })).toEqual({ ok: true, value: 1840, shown: '1840' });
    expect(shapeValue('Labels', { kind: 'text', text: 'desk, leeds' }, 'array', 'string')).toEqual({ ok: true, value: ['desk', 'leeds'], shown: 'desk, leeds' });
    expect(shapeValue('PO number', { kind: 'text', text: '  PO-12345 ' })).toEqual({ ok: true, value: 'PO-12345', shown: 'PO-12345' });
  });
  it('refuses empty or malformed input with a plain sentence', () => {
    expect(shapeValue('Amount', { kind: 'number', text: 'twelve' })).toEqual({ ok: false, error: 'Amount needs a number, like 1840.' });
    expect(shapeValue('Cost centre', { kind: 'select', option: null })).toEqual({ ok: false, error: 'Pick a value for Cost centre.' });
    expect(shapeValue('Needed by', { kind: 'date', date: '' })).toEqual({ ok: false, error: 'Pick a date for Needed by.' });
  });
  it('writes the saved sentence', () => {
    expect(savedSentence([{ fieldName: 'Cost centre', shown: 'FIN-204' }])).toBe('Cost centre saved as FIN-204.');
    expect(savedSentence([{ fieldName: 'Cost centre', shown: 'a' }, { fieldName: 'PO number', shown: 'b' }])).toBe('Cost centre and PO number saved.');
  });
});

describe('small helpers', () => {
  it('explains Jira error codes plainly', () => {
    expect(plainCause({ code: '403', message: 'x' })).toEqual({ code: '403', cause: 'the app isn’t allowed to read workflows on this site' });
    expect(plainCause({ code: 'WEIRD', message: 'Something broke.' }).cause).toBe('something broke');
  });
  it('says how long ago', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(ago('2026-12-18T11:59:48Z', now)).toBe('12 seconds ago');
    expect(ago('2026-12-18T11:56:00Z', now)).toBe('4 minutes ago');
    expect(ago('2026-12-18T12:00:00Z', now)).toBe('just now');
  });
  it('keeps the fixture field ids in sync', () => {
    expect(F.costCentre).toBe('customfield_10051');
  });
});

describe('verified moves with a rule Unlatch can\'t read', () => {
  it('says Jira hides it and points at the other app', () => {
    const v = run(S.approved, priya, {}, [{ id: '41', isAvailable: false }, { id: '61', isAvailable: false }, { id: '91', isAvailable: true }]);
    const m = byName(v, 'Archive to ledger');
    expect(m.confidence).toBe('verified');
    expect(text(stateLine(m))).toBe('Not available to you. Jira hides it, and a rule another app added is the likely reason.');
  });
});

describe('speakAs (See as)', () => {
  it('names the person instead of "you"', async () => {
    const { speakAs } = await import('../src/lib/rows');
    expect(speakAs("You can make this move because you're in the Finance approvers role.", 'Dana')).toBe('Dana can make this move because Dana is in the Finance approvers role.');
    expect(speakAs('Not available to you.', 'Dana')).toBe('Not available to Dana.');
    expect(speakAs("You don't have the Administer projects permission.", 'Sam')).toBe('Sam doesn’t have the Administer projects permission.');
    expect(speakAs('Checked when you submit.', 'Sam')).toBe('Checked when Sam submits.');
    expect(speakAs('Your admin\'s message: "Add the date."', 'Sam')).toBe('The admin’s message: "Add the date."');
    expect(speakAs('Not available to you.')).toBe('Not available to you.');
    expect(speakAs("2 sub-tasks aren't in Done yet.")).toBe('2 sub-tasks aren’t in Done yet.');
  });
});

describe('sub-task block with a required field behind it (practice UNLP-2)', () => {
  it('leads with the sub-tasks and names the field still needed', async () => {
    const { stateLine, subtaskHelper } = await import('../src/lib/rows');
    const P = await import('@fixtures/practice');
    const issue = P.practiceItems()['UNLP-2'];
    const v = evaluateIssue({ workflow: P.workflowFor(issue), issue, viewer: P.practiceViewer(P.PEOPLE.priya, [P.ROLE.members]), directory: P.practiceDirectory });
    const m = v.moves.find((x) => x.name === 'Send for approval')!;
    const line = stateLine(m);
    expect(line.lead).toBe('Blocked by 2 open sub-tasks.');
    expect(line.body.map((s) => s.t).join('')).toBe('Then it needs Due date.');
    expect(subtaskHelper(2, ['Due date'])).toBe('Finish both, then fill in Due date when you make the move.');
  });
});

describe('rule lines and move titles', () => {
  const line = { lead: 'Not available to you.', body: [{ t: 'Nobody in this project can make this move right now.' }] };
  it('shows the detail instead of repeating the headline', () => {
    const r = { sentence: 'Nobody in this project can make this move right now.', detail: 'Only the Legal role can make it, and it has no members.' } as Parameters<typeof ruleLine>[0];
    expect(ruleLine(r, line)).toEqual({ main: 'Only the Legal role can make it, and it has no members.' });
  });
  it('keeps a different sentence with its detail', () => {
    const r = { sentence: 'You moved this item, so someone else has to make this move.', detail: 'This keeps one person from both doing and checking the same step.' } as Parameters<typeof ruleLine>[0];
    expect(ruleLine(r, line)).toEqual({ main: r.sentence, detail: r.detail });
  });
  it('drops "to Done" when the move is named after its target', () => {
    const m = (name: string, to: string) => ({ name, toStatus: { id: '1', name: to, category: 'done' } }) as MoveVerdict;
    expect(targetSuffix(m('Done', 'Done'))).toBe('');
    expect(targetSuffix(m('Approve', 'Approved'))).toBe(' to Approved');
  });
});

