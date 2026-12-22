<p align="center"><img src="design/logo.svg" width="56" alt="Unlatch logo"></p>

# Unlatch

**See why a Jira work item won't move for you, and who can move it.**

Unlatch reads the workflow rules your Jira site already has and checks them against you: your roles, your groups, your permissions, the item's fields, its sub-tasks and its history. For every move out of the current status, it tells you whether you can make it. If you can't, it says why in one plain sentence, and it gives you the fix right there: fill the missing field, open the sub-tasks that are holding it up, or ask the role that can make the move. There is nothing to configure. It works on the rules you already have.

![Without Unlatch, the Approve move is just missing. With Unlatch, the panel shows the two rules that stop you, verified by Jira.](docs/screenshots/hero.png)

## Why I built it

In Jira, a move you can't make usually just isn't there. The Approve button is missing, and nothing tells you whether that's because of your role, a sub-task, a field, or something you did earlier. People ask their admin, the admin opens the workflow editor, and someone works out which condition fired. People have asked Atlassian to explain blocked transitions since 2005. All three requests below were closed without the change:
- [JRACLOUD-5705](https://jira.atlassian.com/browse/JRACLOUD-5705) (2005, closed as Won't Do): "displaying 'why' when conditions reject workflow steps".
- [JRACLOUD-59142](https://jira.atlassian.com/browse/JRACLOUD-59142) (2015, closed as Won't Fix): let users view workflow conditions and validators from the issue page.
- [JRACLOUD-71970](https://jira.atlassian.com/browse/JRACLOUD-71970) (2019, closed for low engagement): show the transition that sub-tasks block, with an explanation on screen.

Two requests are still open. [JRACLOUD-99812](https://jira.atlassian.com/browse/JRACLOUD-99812) (October 2026) asks to keep role-restricted moves visible to everyone. [ROVO-419](https://jira.atlassian.com/browse/ROVO-419) reports that Rovo can't move a work item when the move has a field validator.

Business teams feel this most, because their workflows are approval chains: purchase requests, contracts, hiring, content sign-off. Picture a purchase request that needs approving before a supplier's quote runs out. The requester sees no Approve button and doesn't know who to chase. The approver can't see it either, because they moved it to Awaiting approval themselves and separation of duties now blocks them. Nobody is told. The request waits until someone opens the workflow editor. Atlassian's [State of Teams 2025](https://www.atlassian.com/blog/state-of-teams-2025) says "leaders and teams waste 25% of their time just searching for answers". "Why can't I approve this?" is one of those answers.

## What it does

**For the person who is stuck**, in a panel on every work item:
- A door strip shows the current status and every move out of it. Each door shows its state by shape, word and colour: open, fixable by you, ask someone, or can't check.
- One sentence per move, written to you. For example: "Only the Finance approvers role can make this move.", "You moved this item from In review to Awaiting approval, so someone else has to make this move.", "2 sub-tasks aren't in Done yet.", "Only the reporter or people with the Administer projects permission can make this move."
- The fix, in place:
  - Fill the required field and make the move in one step.
  - Open the blocking sub-tasks.
  - Ask the role. Jira sends the notification to the role's members, and you never see who they are. If Jira can't send email, Unlatch posts a comment that @mentions them instead.
- A label on every answer that says where it came from:

| Label | When |
|---|---|
| **Verified by Jira** | Jira's own transitions check, run as you, agrees with Unlatch. |
| **Computed from your rules** | Worked out from the rules only: See as, the audit, or when Jira's check didn't answer. |
| **Jira disagrees** | Unlatch and Jira's check disagree. Unlatch shows Jira's answer and says so. |
| **Unlatch can't check this rule** | The move depends on another app's rule or a Jira expression. Unlatch never guesses. |

If nobody can make a move at all, for example because the only role allowed has no members, the panel says so: "Nobody in this project can make this move right now." It offers to tell a project admin instead of sending a request nobody receives.

<img src="docs/screenshots/panel-light.png" width="340" alt="The Unlatch panel on UNLP-1: four moves, one open, and why the others are closed">

**For admins**, on the project page:
- **Audit.** Lists the moves your team gets stuck on, with the open items waiting behind each one:
  - a role or group with no members,
  - a separation-of-duties rule when only one person holds the role,
  - a status whose only exit is automation,
  - a required field that isn't on the move's screen, when an open item behind the move has that field empty.
- **See as.** Shows any person's view of an item, labelled "Computed from your rules".
- **Practice project.** For Jira admins. One click creates "Purchase requests (practice)": a workflow with a Finance approvers role, separation of duties, a sub-task rule, a required due date, an empty Legal reviewers role, and 7 sample items. You can then try Unlatch on a site whose own workflows have no rules. Unlatch adds up to two other people on your site to the Finance approvers role, so the approval has someone to ask. Removal deletes exactly what it created.

**For Rovo**: an Unlatch agent, two actions and a skill.
- `explain-blockers` (GET). Ask "Why can't I approve UNLP-1?" in Rovo chat and the agent answers from the same engine, with the same labels. It never names role members, because the action never returns them.
- `make-move` (UPDATE). Ask "Send UNLP-7 for approval". The agent confirms with you, then the action checks the move against the rules before it touches Jira. If a rule hides the move, nothing changes and you get the reasons. If the move only needs a field, the agent asks you for the value, saves it, and makes the move. Rovo has an open ticket saying it can't move a work item when the move has a field value validator ([ROVO-419](https://jira.atlassian.com/browse/ROVO-419)). Unlatch checks the workflow rules before it moves anything, and asks for the field values a required-field validator needs. A validator that needs a comment typed with the move isn't handled yet: Unlatch marks it "can't check" and Jira decides.
- The skill packages both actions, so other Rovo agents can use them.

| Project page: audit, See as and the practice guide | Panel in dark mode: a field to fill, and a move only the reporter or an admin can make |
|---|---|
| ![Project page](docs/screenshots/project-page.png) | ![Panel, dark](docs/screenshots/panel-dark.png) |

The screenshots come from the local preview with sample data (`static/app/scripts/screenshots.mjs`), not from a live site. As of Dec 22, 2026, Unlatch is deployed and installed on a Jira Cloud site but hasn't been exercised there in a browser, so every image here is from the preview. Every state the panel can show is in [docs/screenshots](docs/screenshots). The left half of the top image is a drawn illustration of a status menu, not a Jira screenshot (design/hero/).

### How it differs from Jira's "Explain workflow"
Atlassian's built-in Explain workflow skill, which you can open from a work item's status menu, explains the workflow and how to move between statuses. For conditions, it doesn't show the user, group, permission or field the rule names. Unlatch answers for one person and one item. It evaluates each rule against you, checks the result with Jira, gives you the fix in place, and gives admins an audit of moves nobody can make.

It also isn't a stale-work finder. Apps that flag stuck work look at age, owners and "is blocked by" links. Unlatch looks at the workflow's own rules, the conditions and validators that decide whether this person can make this move now.

And it isn't only an admin tool. Workflow analysers for admins, some with an access simulator, answer the question from the workflow editor's side. Unlatch puts the answer on the item, for the person who is stuck, checks it against Jira's own transitions check run as that person, and offers the fix right there.

## How it works

```
work item + you
      │
      ▼
JiraGateway ── reads, through the Jira REST API ──┐
  • the workflow for this project and work type (POST /rest/api/3/workflows, as the app)
  • the item with its changelog, sub-tasks and child items (as you)
  • the roles and groups the rules mention, with member counts
  • your permissions on this item (GET /mypermissions, as you)
      │
      ▼
Rule engine (src/engine, pure TypeScript, no network)
  • one evaluator per Atlassian system rule, combined with the workflow's ALL / ANY groups
  • a sentence and a fix for every rule
      │
      ▼
Oracle merge
  • Jira's own answer: GET /issue/{key}/transitions?includeUnavailableTransitions=true, as you
  • agree → "Verified by Jira"; disagree → Jira wins, and the panel says so
      │
      ▼
Issue panel · project page · Rovo actions
```

The engine is pure and deterministic, so the panel, the audit, the Rovo actions, the tests and the evaluation all run the same code.

### Rules Unlatch reads

| Rule key | What Unlatch says |
|---|---|
| `system:restrict-issue-transition` | Who can make the move: roles, groups, permissions, assignee, reporter, user and group fields, and deny fields. |
| `system:separation-of-duties` | That you made the earlier step, so someone else has to make this one. |
| `system:parent-or-child-blocking-condition` | Which sub-tasks aren't finished, with links. |
| `system:previous-status-condition` | Which status the item has to have passed through. |
| `system:check-field-value` | Which value a field needs (string, number, date, option). |
| `system:restrict-from-all-users` | That automation makes this move. |
| `system:jsd-approvals-block-until-approved` / `-rejected`, `system:block-in-progress-approval` | That the move waits on an approval. Jira checks the approval itself. |
| `system:validate-field-value` | Required, changed, single value, regex, date comparison and date window checks, with your admin's own error message. |
| `system:check-permission-validator` | The permission Jira will check when you submit. |
| `system:parent-or-child-blocking-validator` | Which status the parent has to be in. |
| `system:previous-status-validator` | As the condition, checked on submit. |
| `system:proforma-forms-attached` / `-submitted` | That forms are checked on submit. |
| Anything else | "Unlatch can't check this rule." Jira has the final say. |

### Privacy
By default Unlatch names roles and groups, never their members. That is one step past Atlassian's own "Explain workflow", which doesn't show the user, group, permission or field named in a condition. I think it's the right step: project members can already see project role names, and naming the role is what lets you ask it. A Jira admin can turn on names in the settings page. Asking a role sends a Jira notification that the server resolves; the member list never reaches the browser. Unlatch stores only its settings and the practice project record in Forge storage. It has no external egress.

## Evaluation

These are measured numbers. `npm run eval` reproduces the offline ones.

**Offline**: 5,000 generated workflows, items and people (seed 7), covering 10,094 moves and 23,193 sentences. The results are in [eval/results/offline.json](eval/results/offline.json).

| Check | Result |
|---|---|
| Evaluations that threw | 0 |
| Member names in output with names off | 0 |
| Raw ids (custom field ids, account ids, status ids) in sentences | 0 |
| Agreement with a separately written reference model (hidden vs not hidden) | 8,484 of 8,484 moves (100%) |
| Largest Rovo action answer | 2,838 bytes (our own budget is 20 KB) |
| Engine time per item, p50 / p95 | 0.020 ms / 0.074 ms (Node 24, one run; varies by machine) |

The reference model is a second, smaller implementation of the common rules. It catches logic slips, and it found one: an empty number field compared with "not equal" was treated as failing. I fixed it in the engine. Both models were written for this project, so this is a consistency check, not ground truth. The engine also follows Jira where Jira's behaviour surprises people. For example, the sub-task rule lets a move through when there are no sub-tasks at all; Atlassian confirmed this as "Not a bug" in [JRACLOUD-100341](https://jira.atlassian.com/browse/JRACLOUD-100341), and a test pins it.

**Live**: `npm run eval:live` compares the engine with Jira's own transitions check on every open item of a real site, for the token owner. Unlatch was deployed to production and installed on a Jira Cloud demo site on Dec 21, 2026. This comparison hasn't been run there yet, so there is no live number in this README.

**Tests**: 74 backend tests (`npm test`) and 28 UI tests (`npm run test:ui`):
- every system rule,
- the ALL and ANY logic,
- the oracle merge,
- the audit,
- the REST mappers, checked against payloads in the documented shapes,
- the gateway against a fake Jira: verified, See as and unavailable-oracle paths, ask with notify and the comment fallback,
- the practice project: its workflow (built by the same code that sends it to Jira), its create and remove steps, retries after a half-finished build, and a guide that uses the keys Jira really gave the items,
- the panel's wording helpers, including See as,
- the `make-move` pre-flight: hidden moves are never attempted, missing fields are asked for, bad values are refused,
- rich-text fields (Description) are sent as documents, as REST v3 requires,
- the resolvers through the real Forge handler: key validation, admin-only actions, error messages, and the Rovo actions' input checks and identity fallback.

**Requests against Jira's published spec**: `npm run test:contract` downloads Atlassian's REST v3 OpenAPI file and runs the same tests with every request checked against it. The operation has to exist and not be deprecated, every query parameter has to be documented, and every JSON body has to match the schema. On 2026-12-19 it checked 32 operations, from the panel's reads and the Ask notification through every step of building and removing the practice project, with no mismatches. This catches malformed requests before a real site sees them. It can't catch rules the spec doesn't state, so the live run is still the real test.

## Try it

- **Install on a Jira Cloud site:** use the installation link on the Devpost page (production build, App ID de2b21ae-c66e-463c-a582-5bf37f269054).
- **Then:** Jira settings → Apps → Unlatch → **Create practice project** ([before](docs/screenshots/admin-create.png), [after](docs/screenshots/admin-page.png)). When it's built, the card lists the items to try, with their real keys.
- **Run locally:**
  ```
  npm ci && npm --prefix static/app ci
  npm run typecheck        # backend types
  npm test                 # engine, mappers, gateway, practice, resolvers
  npm run test:contract    # the same, with every request checked against Jira's REST v3 spec (downloads it)
  npm run practice:live -- build|status|remove   # the practice project on a real site, with an API token (see eval/practice-live.ts)
  npm run test:ui          # UI wording helpers
  npm run eval             # offline evaluation (rewrites eval/results/offline.json)
  npm run check:manifest   # builds the UI, then checks the Forge manifest schema; no login needed
  npm --prefix static/app run dev   # UI preview on sample data
  ```
  The UI preview runs the real engine in your browser, on the same workflow and items the practice project creates. It is marked "Preview with sample data" and is not a Jira site.
- **Deploy your own:** `forge register`, `npm run build:ui`, `forge deploy`, `forge install`.

## Project layout

```
manifest.yml            Forge modules: issue context panel, project page, admin page, Rovo agent, action, skill
src/engine/             rule engine, evaluation, audit, Rovo answer (pure)
src/jira/               REST mappers, gateway, practice project
src/index.ts            resolvers and the Rovo action handlers
src/fixtures/           practice.ts: the practice project as sample data (preview, screenshots, tests)
                        purchase.ts: a larger sample with custom fields (engine tests)
static/app/             Custom UI (React, Atlassian Design System tokens)
skills/explain-blockers Rovo skill (uses both actions)
resource/agent/         agent prompt
eval/                   offline and live evaluation
design/                 logo, tokens, contrast measurements, screen specs
```

## Limitations
- Rules from other apps and Jira expression rules can't be read through the API, so Unlatch labels them "can't check" and leaves the decision to Jira.
- Approval rules in service projects are shown, but the approval state itself is left to Jira.
- See as is computed from the rules. Jira's transitions check only answers for the person asking, so See as can't be verified the same way.
- Reading workflows needs the `manage:jira-configuration` scope, so a Jira admin installs the app.
- Status history comes from the item's changelog. Very long histories are read up to what the issue endpoint returns.
- The audit reads up to 500 open items per project. Above that it shows the count with a "+".
- Rules that use a permission Jira doesn't know (an app's own permission) are labelled "can't check".
- The `app.rovo` block Atlassian requires for skill apps from 2027-01-05 is in manifest.yml, and `forge lint` and `forge deploy` accept it. The offline schema in @forge/manifest 13.11.0 doesn't list it yet, so `npm run check:manifest` reports it as a note.

## License
MIT. See [LICENSE](LICENSE). The `@forge/*` packages it depends on are Atlassian's, under the Atlassian Developer Terms.
