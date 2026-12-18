# Unlatch UI spec

Every state is drawn in `screens.html`, colours are in `tokens.css`, and measured pairs are in `contrast.md`. Call `view.theme.enable()` first, and read the mode only from `html[data-color-mode]`.

## Layout

**Issue panel** (`jira:issueContext`, 320–360 px wide). Jira draws the title row with the 16 px logo. Our content starts below it with 16 px side padding.

1. **Door strip**: on the sunken surface, 8 px radius.
   - "From" plus the current status lozenge.
   - One door per outgoing move, in equal columns, standing on a 2 px floor line (`border-bold`). Each door is a 28×32 glyph with the move name under it (12/16, at most two lines).
   - A caption row with "You can make N of M moves." on the left and the confidence label on the right.
2. **Move rows**, 4 px apart, sorted by what you can do: open, fixable by you (fill a field, finish sub-tasks), ask someone, can't check. The strip uses the same order.
   - Header grid: 20 px door, then text, then a 24 px toggle.
   - Row body indent: 36 px.
   - When a row is expanded or selected, its header gets the state tint and a 3 px left bar in the state colour.
3. **Footer**: "Checked 12 seconds ago · Refresh".

Each door state has its own shape, words and colour. Never use colour alone.

**Project page** (`jira:projectPage`): a 1fr + 340 px grid. The audit and "Rules Unlatch can't check" go on the left; See as and the practice project on the right.

**Admin page** (`jira:adminPage`): one 700 px column of cards.

## Spacing and type

| Use | Token |
|---|---|
| Panel and card padding | `space.200` |
| Strip padding; strip to rows | `space.150` |
| Header gap; button gap | `space.100` |
| Between rows | `space.050` |
| Body; move name (semibold) | `font.body` 14/20 |
| Door labels, helpers, meta | `font.body.small` 12/16 |
| Card titles | `font.heading.small` |
| Audit numbers | `font.metric.medium` |

## Components

| Element | Component |
|---|---|
| Lozenges | `@atlaskit/lozenge` (appearance from the status category) |
| Move, Ask, Fill, Retry buttons | `@atlaskit/button/new`: default for fixes; primary only for "Save and …" |
| Why toggle | `IconButton`, subtle, chevron, `aria-expanded` |
| Inline field | `@atlaskit/select`, `@atlaskit/textfield` or `@atlaskit/datetime-picker`, chosen from the field type; `@atlaskit/form` for label and error |
| Error, info and disagreement messages | `@atlaskit/section-message` |
| Success after a move | Inline success line in the panel; `@atlaskit/flag` on the pages |
| Empty states | `@atlaskit/empty-state` on pages; a compact custom version in the panel |
| Loading | Custom skeletons (`color.skeleton`) shaped like the strip; `@atlaskit/spinner` in a running row |
| Audit table | `@atlaskit/dynamic-table` (head passed as `{ cells: [...] }`) |
| See as person picker | `@atlaskit/user-picker` |
| Privacy options | `@atlaskit/radio` RadioGroup |
| Remove practice project | `@atlaskit/modal-dialog` to confirm |
| Door strip, door glyphs, confidence labels | **Custom**: SVG sprite in `screens.html` (`#door-*`), using `currentColor` and `--door-knock` |

## Copy

Plain second person.

**State lines**
- Open: "**You can make this move.**"
- Hidden by a role: "**Not available to you.** Only the {role} role can {verb}."
- Sub-tasks: "**Blocked by {n} open sub-tasks.**" Helper: "Finish them and this move opens."
- Validator: "**Checked when you submit.** Needs {field}, which is empty." Helper: "Jira checks this field when you move the item."
- Can't check: "**Unlatch can't check this rule.** It's a custom Jira expression, so we don't guess." (Another app's rule: "It was added by another app…")
- Jira disagrees: "**Jira hides this move from you.** Unlatch read the rules as open to you, so something we can't see is in the way." Badge: "Jira disagrees". Helper: "We show Jira's answer and record the mismatch so it can be fixed."

**Confidence labels**
- "Verified by Jira": only when the oracle confirmed the verdict for the calling user.
- "Verified by Jira, except where marked": when some rows are exceptions.
- "Computed from your rules": for See as, the audit, or when there is no oracle.

**Ask:** "Ask {role}". Helper: "They get a Jira notification with a link to this item. Unlatch doesn't show who is in the role." Then "Sent to {role}.", or with the comment fallback, "Posted a comment that mentions {role}."

**States**
- Loading: "Reading this item's workflow…"
- Moving: "Saving {field}, then moving to {status}…" and "Other moves wait until this one finishes."
- Moved: "**Moved to {status}.** {field} saved as {value}."
- Rejected: "Jira didn't make the move: {Jira's message}." Keep what was typed.
- Empty: "No moves out of {status}" / "This item is in a status its workflow doesn't leave, so there's nothing to unlock." Admins also see: "Want to see Unlatch on a real approval flow? Open the practice project".
- Can't read the workflow: "Unlatch couldn't read this item's workflow" / "Jira answered {code}: {plain cause}. Ask your Jira admin to check Unlatch's access." Buttons: "Try again", "Copy details".
- No oracle: "Jira didn't answer our check, so these verdicts are computed from your rules, not verified."

**Pages**
- Audit reasons, as drawn in `screens.html` (empty audience, field not on the screen, separation of duties). With no doors: "Every move on this project can be made by someone on the team."
- Remove-practice modal: "Remove the practice project? This deletes Purchase requests (practice), its workflow and its 6 items. Nothing else changes."
- Privacy and practice copy are as drawn in `screens.html`.

## Motion

Use ADS tokens only. Under `prefers-reduced-motion: reduce`, every duration is 0 ms.

| Event | Duration | Easing |
|---|---|---|
| Hover, press | `duration.short` 150 ms | `easing.out.practical` |
| Row expand, chevron turn, message in | `duration.medium` 200 ms | `easing.out.bold` |
| Exits | `duration.xshort` 100 ms | `easing.in.practical` |
| Door swings open after a successful move | `duration.long` 250 ms | `easing.out.bold` |

Only one thing moves at a time: the door swings open, then the strip re-renders. Skeletons pulse only when motion is allowed. Under reduced motion the spinner slows but keeps turning, because it is the only sign of progress.

## Focus and keyboard

Tab order in the panel:
1. Strip doors, left to right. Each door is a `button` named "{move}: {state words}". Arrow keys move between doors (roving tabindex), so the strip is one Tab stop.
2. Each row in order: the row's main action, links inside it (sub-task keys), then the Why toggle.
3. Refresh.

Behaviour:
- **Enter** on a door selects its row, scrolls it into view and moves focus to that row's first control.
- **Escape** in an inline field cancels and returns focus to "Fill {field}".
- After a move, focus goes to the success line.
- Rows are `role="list"`. The loading line and the moving line are `role="status"`. Errors are `role="alert"`.
- Focus rings use `border.focused`, 2 px, offset 2 px.
- Rows waiting during a move get `aria-disabled="true"` and stay in the reading order.

Project page order: Run again, the audit rows, See as, then the practice actions.
