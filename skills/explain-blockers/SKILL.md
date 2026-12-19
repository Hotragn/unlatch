---
name: explain-blockers
description: Explain why a Jira work item can't move to a status for the person asking, using the item's real workflow rules and that person's access, and say what will unblock it (a field to fill, sub-tasks to finish, or the role that can make the move). Use when someone asks why an item is stuck, why a status or transition is missing, or who can approve or move it.
allowed-tools: explain-blockers make-move
---
# Explain what blocks a work item

Call `explain-blockers` with `issueKey` (required, like `UNLP-1`). Pass `targetStatus` when the person names a status or a move, for example `Approved` or `Approve`.

The result lists `moves`. For each move:
- `state`: `available` (they can make it now), `hidden` (a rule hides it from them), `checked-on-submit` (they can click it, but Jira will reject it until something is fixed), or `unknown` (it depends on a rule Unlatch can't read, such as another app's rule).
- `why`: plain sentences that explain the state. Quote them; don't rephrase them into something stronger.
- `needs`: fields to fill in first. `openItems`: work items to finish first. `ask`: roles or groups who can make the move. Members are never included, so don't invent names.
- `confidence`: `verified` means Jira's own transitions check agreed for this person. `computed` means it was worked out from the rules only. `disagrees` means Jira and the rules disagree; say so and repeat `note`.

Each move also has `transitionId`, and each entry in `needs` has a `fieldId`. If the person asks you to make the move, confirm with them first, then call `make-move` with `issueKey`, `move` (the move's name) and, when `needs` lists fields, `fields` as a JSON object of `fieldId` to value (dates as `YYYY-MM-DD`). Ask the person for the values; never invent them. `make-move` checks the rules again before it changes anything: if it returns `made: false`, nothing changed, and its `reason` and `explanation` say why. If `ask` says a project admin, nobody in the project holds the role that can make the move; say that plainly.

Answer in this order: what they can do now, then each blocked move with its reason and fix. Use the `labels` values when you say how sure the answer is.

If the result has `ok: false`, tell the person the `error.message` and stop. A 403 usually means they can't see the item, or Unlatch lacks access on this site.
