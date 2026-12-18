# Unlatch contrast check

Every text/background and mark/background pair the Unlatch screens use, in light and dark. This covers the default, hover, pressed, selected/expanded and inert states, focus rings, controls, messages, the project page, the admin page and the brand marks.

**Result: 243 pairs measured (plus 2 decorative pairs listed for reference), 0 failures.** Text needs 4.5:1 or more. Marks (door glyphs, icons, input borders, focus rings, the logo) need 3:1 or more.

## How these were measured

- `node contrast-check.mjs --md` produces the tables below. Run it after any colour change. It reads `tokens.css` directly, so the numbers cannot drift from the tokens.
- ADS values are the fallbacks in `tokens.css`, taken from `@atlaskit/tokens` 20.17.0 (`atlassian-light` and `atlassian-dark` themes).
- Translucent ADS backgrounds (hover, pressed, neutral) are composited over the layer beneath them before measuring, as the browser draws them.
- Ratios use the WCAG 2.x relative-luminance formula.

## Fixes made during the check

1. **Pressed rows (light).** The first-pick accents measured 4.39–4.45:1 for state text on the pressed background. I darkened all four slightly: available #16705A to #136652, hidden #A6452A to #9C3F25, submit #8A5A00 to #7F5300, unknown #5C6476 to #576072. The lowest light state-text pair is now 4.69:1.
2. **Hovered selected items.** ADS `text-selected` on `background-selected-hovered` is 3.92:1 in light. On hover, a selected item's label switches to `--ul-text`.
3. **Tinted row headers.** ADS `text-subtlest` and `link` drop below 4.5:1 on a hovered tint (link measured 4.0:1 with the first-pick tints). So tints go only behind the row header (move name, state line, secondary text), and expanded row bodies sit on the panel surface. This rule is written into `tokens.css`.
4. **Disabled.** ADS `text-disabled` is about 2:1. WCAG allows that for disabled controls, but we never use it to carry meaning. When another move is in flight, the other rows use `--ul-text-inert` (subtlest) plus `aria-disabled` and a "Other moves wait until this one finishes" note, and that still measures 5.1:1 or better. Unlatch never shows an unavailable move as a disabled button; it says why instead.

## Close to the limit

- The ADS focus ring on our light row-header tints measures 3.04–3.09:1. It passes, but darker or more saturated tints would fail. Don't change the tints without rerunning the check.
- The ADS input border on a white panel measures 3.24:1. That is Atlassian's own value, and it passes.

## Not measured here

- Chrome Jira draws itself (the issueContext header, the work item view). Those pairs belong to Atlassian.
- Internals of ADS components we use unchanged (Select menus, Flags, Modals). They use ADS token pairs.
- Decorative shapes that carry no information: skeleton blocks (listed below for reference, 1.1:1), and the 1.3 px knockout lines in the hidden-door glyph, whose shape reads without them.

### Panel text

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Body text on panel | light | `ul-text` #292A2E | ul-surface = #FFFFFF | 14.34:1 | 4.5:1 | pass |
| Body text on panel | dark | `ul-text` #CECFD2 | ul-surface = #1F1F21 | 10.56:1 | 4.5:1 | pass |
| Secondary text on panel | light | `ul-text-subtle` #505258 | ul-surface = #FFFFFF | 7.81:1 | 4.5:1 | pass |
| Secondary text on panel | dark | `ul-text-subtle` #A9ABAF | ul-surface = #1F1F21 | 7.15:1 | 4.5:1 | pass |
| Meta text (time, "Computed from your rules") on panel | light | `ul-text-subtlest` #6B6E76 | ul-surface = #FFFFFF | 5.10:1 | 4.5:1 | pass |
| Meta text (time, "Computed from your rules") on panel | dark | `ul-text-subtlest` #96999E | ul-surface = #1F1F21 | 5.76:1 | 4.5:1 | pass |
| Link on panel | light | `ul-link` #1868DB | ul-surface = #FFFFFF | 5.20:1 | 4.5:1 | pass |
| Link on panel | dark | `ul-link` #669DF1 | ul-surface = #1F1F21 | 6.00:1 | 4.5:1 | pass |
| Body text on sunken area (strip, empty state) | light | `ul-text` #292A2E | ul-surface-sunken = #F8F8F8 | 13.50:1 | 4.5:1 | pass |
| Body text on sunken area (strip, empty state) | dark | `ul-text` #CECFD2 | ul-surface-sunken = #18191A | 11.30:1 | 4.5:1 | pass |
| Secondary text on sunken area | light | `ul-text-subtle` #505258 | ul-surface-sunken = #F8F8F8 | 7.35:1 | 4.5:1 | pass |
| Secondary text on sunken area | dark | `ul-text-subtle` #A9ABAF | ul-surface-sunken = #18191A | 7.66:1 | 4.5:1 | pass |
| Inert row text (another move in flight) | light | `ul-text-inert` #6B6E76 | ul-surface = #FFFFFF | 5.10:1 | 4.5:1 | pass |
| Inert row text (another move in flight) | dark | `ul-text-inert` #96999E | ul-surface = #1F1F21 | 5.76:1 | 4.5:1 | pass |

### Door row: available

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| State line on panel (default) | light | `ul-available` #136652 | ul-surface = #FFFFFF | 6.89:1 | 4.5:1 | pass |
| State line on panel (default) | dark | `ul-available` #6FCFAF | ul-surface = #1F1F21 | 8.79:1 | 4.5:1 | pass |
| State line on hover | light | `ul-available` #136652 | ul-surface + ul-hover = #F0F1F2 | 6.09:1 | 4.5:1 | pass |
| State line on hover | dark | `ul-available` #6FCFAF | ul-surface + ul-hover = #2B2B2E | 7.54:1 | 4.5:1 | pass |
| State line on pressed | light | `ul-available` #136652 | ul-surface + ul-pressed = #DDDEDD | 5.10:1 | 4.5:1 | pass |
| State line on pressed | dark | `ul-available` #6FCFAF | ul-surface + ul-pressed = #37373A | 6.34:1 | 4.5:1 | pass |
| State line on selected/expanded header | light | `ul-available` #136652 | ul-available-tint = #E4F2EC | 5.97:1 | 4.5:1 | pass |
| State line on selected/expanded header | dark | `ul-available` #6FCFAF | ul-available-tint = #17302A | 7.52:1 | 4.5:1 | pass |
| State line on selected header, hovered | light | `ul-available` #136652 | ul-available-tint + ul-hover = #D7E5E0 | 5.30:1 | 4.5:1 | pass |
| State line on selected header, hovered | dark | `ul-available` #6FCFAF | ul-available-tint + ul-hover = #243B36 | 6.40:1 | 4.5:1 | pass |
| Move name on selected/expanded header | light | `ul-text` #292A2E | ul-available-tint = #E4F2EC | 12.43:1 | 4.5:1 | pass |
| Move name on selected/expanded header | dark | `ul-text` #CECFD2 | ul-available-tint = #17302A | 9.03:1 | 4.5:1 | pass |
| Move name on selected header, hovered | light | `ul-text` #292A2E | ul-available-tint + ul-hover = #D7E5E0 | 11.04:1 | 4.5:1 | pass |
| Move name on selected header, hovered | dark | `ul-text` #CECFD2 | ul-available-tint + ul-hover = #243B36 | 7.69:1 | 4.5:1 | pass |
| Secondary text on selected header | light | `ul-text-subtle` #505258 | ul-available-tint = #E4F2EC | 6.77:1 | 4.5:1 | pass |
| Secondary text on selected header | dark | `ul-text-subtle` #A9ABAF | ul-available-tint = #17302A | 6.12:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | light | `ul-text-subtle` #505258 | ul-available-tint + ul-hover = #D7E5E0 | 6.01:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | dark | `ul-text-subtle` #A9ABAF | ul-available-tint + ul-hover = #243B36 | 5.21:1 | 4.5:1 | pass |
| Door glyph on panel | light | `ul-available` #136652 | ul-surface = #FFFFFF | 6.89:1 | 3:1 | pass |
| Door glyph on panel | dark | `ul-available` #6FCFAF | ul-surface = #1F1F21 | 8.79:1 | 3:1 | pass |
| Door glyph on sunken strip | light | `ul-available` #136652 | ul-surface-sunken = #F8F8F8 | 6.48:1 | 3:1 | pass |
| Door glyph on sunken strip | dark | `ul-available` #6FCFAF | ul-surface-sunken = #18191A | 9.41:1 | 3:1 | pass |
| Door glyph on strip, hovered | light | `ul-available` #136652 | ul-surface-sunken + ul-hover = #EAEBEC | 5.77:1 | 3:1 | pass |
| Door glyph on strip, hovered | dark | `ul-available` #6FCFAF | ul-surface-sunken + ul-hover = #252627 | 8.10:1 | 3:1 | pass |
| Door glyph on selected header | light | `ul-available` #136652 | ul-available-tint = #E4F2EC | 5.97:1 | 3:1 | pass |
| Door glyph on selected header | dark | `ul-available` #6FCFAF | ul-available-tint = #17302A | 7.52:1 | 3:1 | pass |
| Selected left bar against panel | light | `ul-available` #136652 | ul-surface = #FFFFFF | 6.89:1 | 3:1 | pass |
| Selected left bar against panel | dark | `ul-available` #6FCFAF | ul-surface = #1F1F21 | 8.79:1 | 3:1 | pass |
| Focus ring on selected header | light | `ul-focus` #4688EC | ul-available-tint = #E4F2EC | 3.04:1 | 3:1 | pass |
| Focus ring on selected header | dark | `ul-focus` #8FB8F6 | ul-available-tint = #17302A | 6.94:1 | 3:1 | pass |

### Door row: hidden

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| State line on panel (default) | light | `ul-hidden` #9C3F25 | ul-surface = #FFFFFF | 6.66:1 | 4.5:1 | pass |
| State line on panel (default) | dark | `ul-hidden` #F0A487 | ul-surface = #1F1F21 | 8.12:1 | 4.5:1 | pass |
| State line on hover | light | `ul-hidden` #9C3F25 | ul-surface + ul-hover = #F0F1F2 | 5.89:1 | 4.5:1 | pass |
| State line on hover | dark | `ul-hidden` #F0A487 | ul-surface + ul-hover = #2B2B2E | 6.97:1 | 4.5:1 | pass |
| State line on pressed | light | `ul-hidden` #9C3F25 | ul-surface + ul-pressed = #DDDEDD | 4.94:1 | 4.5:1 | pass |
| State line on pressed | dark | `ul-hidden` #F0A487 | ul-surface + ul-pressed = #37373A | 5.86:1 | 4.5:1 | pass |
| State line on selected/expanded header | light | `ul-hidden` #9C3F25 | ul-hidden-tint = #FBECE6 | 5.79:1 | 4.5:1 | pass |
| State line on selected/expanded header | dark | `ul-hidden` #F0A487 | ul-hidden-tint = #3A2520 | 7.07:1 | 4.5:1 | pass |
| State line on selected header, hovered | light | `ul-hidden` #9C3F25 | ul-hidden-tint + ul-hover = #EDDFDB | 5.13:1 | 4.5:1 | pass |
| State line on selected header, hovered | dark | `ul-hidden` #F0A487 | ul-hidden-tint + ul-hover = #44312D | 6.02:1 | 4.5:1 | pass |
| Move name on selected/expanded header | light | `ul-text` #292A2E | ul-hidden-tint = #FBECE6 | 12.45:1 | 4.5:1 | pass |
| Move name on selected/expanded header | dark | `ul-text` #CECFD2 | ul-hidden-tint = #3A2520 | 9.20:1 | 4.5:1 | pass |
| Move name on selected header, hovered | light | `ul-text` #292A2E | ul-hidden-tint + ul-hover = #EDDFDB | 11.04:1 | 4.5:1 | pass |
| Move name on selected header, hovered | dark | `ul-text` #CECFD2 | ul-hidden-tint + ul-hover = #44312D | 7.82:1 | 4.5:1 | pass |
| Secondary text on selected header | light | `ul-text-subtle` #505258 | ul-hidden-tint = #FBECE6 | 6.78:1 | 4.5:1 | pass |
| Secondary text on selected header | dark | `ul-text-subtle` #A9ABAF | ul-hidden-tint = #3A2520 | 6.23:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | light | `ul-text-subtle` #505258 | ul-hidden-tint + ul-hover = #EDDFDB | 6.02:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | dark | `ul-text-subtle` #A9ABAF | ul-hidden-tint + ul-hover = #44312D | 5.30:1 | 4.5:1 | pass |
| Door glyph on panel | light | `ul-hidden` #9C3F25 | ul-surface = #FFFFFF | 6.66:1 | 3:1 | pass |
| Door glyph on panel | dark | `ul-hidden` #F0A487 | ul-surface = #1F1F21 | 8.12:1 | 3:1 | pass |
| Door glyph on sunken strip | light | `ul-hidden` #9C3F25 | ul-surface-sunken = #F8F8F8 | 6.27:1 | 3:1 | pass |
| Door glyph on sunken strip | dark | `ul-hidden` #F0A487 | ul-surface-sunken = #18191A | 8.69:1 | 3:1 | pass |
| Door glyph on strip, hovered | light | `ul-hidden` #9C3F25 | ul-surface-sunken + ul-hover = #EAEBEC | 5.58:1 | 3:1 | pass |
| Door glyph on strip, hovered | dark | `ul-hidden` #F0A487 | ul-surface-sunken + ul-hover = #252627 | 7.48:1 | 3:1 | pass |
| Door glyph on selected header | light | `ul-hidden` #9C3F25 | ul-hidden-tint = #FBECE6 | 5.79:1 | 3:1 | pass |
| Door glyph on selected header | dark | `ul-hidden` #F0A487 | ul-hidden-tint = #3A2520 | 7.07:1 | 3:1 | pass |
| Selected left bar against panel | light | `ul-hidden` #9C3F25 | ul-surface = #FFFFFF | 6.66:1 | 3:1 | pass |
| Selected left bar against panel | dark | `ul-hidden` #F0A487 | ul-surface = #1F1F21 | 8.12:1 | 3:1 | pass |
| Focus ring on selected header | light | `ul-focus` #4688EC | ul-hidden-tint = #FBECE6 | 3.04:1 | 3:1 | pass |
| Focus ring on selected header | dark | `ul-focus` #8FB8F6 | ul-hidden-tint = #3A2520 | 7.07:1 | 3:1 | pass |

### Door row: submit

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| State line on panel (default) | light | `ul-submit` #7F5300 | ul-surface = #FFFFFF | 6.69:1 | 4.5:1 | pass |
| State line on panel (default) | dark | `ul-submit` #E6B455 | ul-surface = #1F1F21 | 8.64:1 | 4.5:1 | pass |
| State line on hover | light | `ul-submit` #7F5300 | ul-surface + ul-hover = #F0F1F2 | 5.91:1 | 4.5:1 | pass |
| State line on hover | dark | `ul-submit` #E6B455 | ul-surface + ul-hover = #2B2B2E | 7.41:1 | 4.5:1 | pass |
| State line on pressed | light | `ul-submit` #7F5300 | ul-surface + ul-pressed = #DDDEDD | 4.96:1 | 4.5:1 | pass |
| State line on pressed | dark | `ul-submit` #E6B455 | ul-surface + ul-pressed = #37373A | 6.23:1 | 4.5:1 | pass |
| State line on selected/expanded header | light | `ul-submit` #7F5300 | ul-submit-tint = #FAF0DA | 5.91:1 | 4.5:1 | pass |
| State line on selected/expanded header | dark | `ul-submit` #E6B455 | ul-submit-tint = #342A16 | 7.40:1 | 4.5:1 | pass |
| State line on selected header, hovered | light | `ul-submit` #7F5300 | ul-submit-tint + ul-hover = #ECE3CF | 5.24:1 | 4.5:1 | pass |
| State line on selected header, hovered | dark | `ul-submit` #E6B455 | ul-submit-tint + ul-hover = #3F3624 | 6.25:1 | 4.5:1 | pass |
| Move name on selected/expanded header | light | `ul-text` #292A2E | ul-submit-tint = #FAF0DA | 12.66:1 | 4.5:1 | pass |
| Move name on selected/expanded header | dark | `ul-text` #CECFD2 | ul-submit-tint = #342A16 | 9.05:1 | 4.5:1 | pass |
| Move name on selected header, hovered | light | `ul-text` #292A2E | ul-submit-tint + ul-hover = #ECE3CF | 11.23:1 | 4.5:1 | pass |
| Move name on selected header, hovered | dark | `ul-text` #CECFD2 | ul-submit-tint + ul-hover = #3F3624 | 7.64:1 | 4.5:1 | pass |
| Secondary text on selected header | light | `ul-text-subtle` #505258 | ul-submit-tint = #FAF0DA | 6.90:1 | 4.5:1 | pass |
| Secondary text on selected header | dark | `ul-text-subtle` #A9ABAF | ul-submit-tint = #342A16 | 6.13:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | light | `ul-text-subtle` #505258 | ul-submit-tint + ul-hover = #ECE3CF | 6.12:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | dark | `ul-text-subtle` #A9ABAF | ul-submit-tint + ul-hover = #3F3624 | 5.17:1 | 4.5:1 | pass |
| Door glyph on panel | light | `ul-submit` #7F5300 | ul-surface = #FFFFFF | 6.69:1 | 3:1 | pass |
| Door glyph on panel | dark | `ul-submit` #E6B455 | ul-surface = #1F1F21 | 8.64:1 | 3:1 | pass |
| Door glyph on sunken strip | light | `ul-submit` #7F5300 | ul-surface-sunken = #F8F8F8 | 6.30:1 | 3:1 | pass |
| Door glyph on sunken strip | dark | `ul-submit` #E6B455 | ul-surface-sunken = #18191A | 9.24:1 | 3:1 | pass |
| Door glyph on strip, hovered | light | `ul-submit` #7F5300 | ul-surface-sunken + ul-hover = #EAEBEC | 5.60:1 | 3:1 | pass |
| Door glyph on strip, hovered | dark | `ul-submit` #E6B455 | ul-surface-sunken + ul-hover = #252627 | 7.96:1 | 3:1 | pass |
| Door glyph on selected header | light | `ul-submit` #7F5300 | ul-submit-tint = #FAF0DA | 5.91:1 | 3:1 | pass |
| Door glyph on selected header | dark | `ul-submit` #E6B455 | ul-submit-tint = #342A16 | 7.40:1 | 3:1 | pass |
| Selected left bar against panel | light | `ul-submit` #7F5300 | ul-surface = #FFFFFF | 6.69:1 | 3:1 | pass |
| Selected left bar against panel | dark | `ul-submit` #E6B455 | ul-surface = #1F1F21 | 8.64:1 | 3:1 | pass |
| Focus ring on selected header | light | `ul-focus` #4688EC | ul-submit-tint = #FAF0DA | 3.09:1 | 3:1 | pass |
| Focus ring on selected header | dark | `ul-focus` #8FB8F6 | ul-submit-tint = #342A16 | 6.96:1 | 3:1 | pass |

### Door row: unknown

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| State line on panel (default) | light | `ul-unknown` #576072 | ul-surface = #FFFFFF | 6.32:1 | 4.5:1 | pass |
| State line on panel (default) | dark | `ul-unknown` #A8B0C0 | ul-surface = #1F1F21 | 7.55:1 | 4.5:1 | pass |
| State line on hover | light | `ul-unknown` #576072 | ul-surface + ul-hover = #F0F1F2 | 5.59:1 | 4.5:1 | pass |
| State line on hover | dark | `ul-unknown` #A8B0C0 | ul-surface + ul-hover = #2B2B2E | 6.48:1 | 4.5:1 | pass |
| State line on pressed | light | `ul-unknown` #576072 | ul-surface + ul-pressed = #DDDEDD | 4.69:1 | 4.5:1 | pass |
| State line on pressed | dark | `ul-unknown` #A8B0C0 | ul-surface + ul-pressed = #37373A | 5.44:1 | 4.5:1 | pass |
| State line on selected/expanded header | light | `ul-unknown` #576072 | ul-unknown-tint = #EDEFF3 | 5.49:1 | 4.5:1 | pass |
| State line on selected/expanded header | dark | `ul-unknown` #A8B0C0 | ul-unknown-tint = #2A2C33 | 6.40:1 | 4.5:1 | pass |
| State line on selected header, hovered | light | `ul-unknown` #576072 | ul-unknown-tint + ul-hover = #DFE2E7 | 4.87:1 | 4.5:1 | pass |
| State line on selected header, hovered | dark | `ul-unknown` #A8B0C0 | ul-unknown-tint + ul-hover = #36373F | 5.43:1 | 4.5:1 | pass |
| Move name on selected/expanded header | light | `ul-text` #292A2E | ul-unknown-tint = #EDEFF3 | 12.45:1 | 4.5:1 | pass |
| Move name on selected/expanded header | dark | `ul-text` #CECFD2 | ul-unknown-tint = #2A2C33 | 8.95:1 | 4.5:1 | pass |
| Move name on selected header, hovered | light | `ul-text` #292A2E | ul-unknown-tint + ul-hover = #DFE2E7 | 11.04:1 | 4.5:1 | pass |
| Move name on selected header, hovered | dark | `ul-text` #CECFD2 | ul-unknown-tint + ul-hover = #36373F | 7.59:1 | 4.5:1 | pass |
| Secondary text on selected header | light | `ul-text-subtle` #505258 | ul-unknown-tint = #EDEFF3 | 6.78:1 | 4.5:1 | pass |
| Secondary text on selected header | dark | `ul-text-subtle` #A9ABAF | ul-unknown-tint = #2A2C33 | 6.06:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | light | `ul-text-subtle` #505258 | ul-unknown-tint + ul-hover = #DFE2E7 | 6.01:1 | 4.5:1 | pass |
| Secondary text on selected header, hovered | dark | `ul-text-subtle` #A9ABAF | ul-unknown-tint + ul-hover = #36373F | 5.14:1 | 4.5:1 | pass |
| Door glyph on panel | light | `ul-unknown` #576072 | ul-surface = #FFFFFF | 6.32:1 | 3:1 | pass |
| Door glyph on panel | dark | `ul-unknown` #A8B0C0 | ul-surface = #1F1F21 | 7.55:1 | 3:1 | pass |
| Door glyph on sunken strip | light | `ul-unknown` #576072 | ul-surface-sunken = #F8F8F8 | 5.95:1 | 3:1 | pass |
| Door glyph on sunken strip | dark | `ul-unknown` #A8B0C0 | ul-surface-sunken = #18191A | 8.08:1 | 3:1 | pass |
| Door glyph on strip, hovered | light | `ul-unknown` #576072 | ul-surface-sunken + ul-hover = #EAEBEC | 5.30:1 | 3:1 | pass |
| Door glyph on strip, hovered | dark | `ul-unknown` #A8B0C0 | ul-surface-sunken + ul-hover = #252627 | 6.96:1 | 3:1 | pass |
| Door glyph on selected header | light | `ul-unknown` #576072 | ul-unknown-tint = #EDEFF3 | 5.49:1 | 3:1 | pass |
| Door glyph on selected header | dark | `ul-unknown` #A8B0C0 | ul-unknown-tint = #2A2C33 | 6.40:1 | 3:1 | pass |
| Selected left bar against panel | light | `ul-unknown` #576072 | ul-surface = #FFFFFF | 6.32:1 | 3:1 | pass |
| Selected left bar against panel | dark | `ul-unknown` #A8B0C0 | ul-surface = #1F1F21 | 7.55:1 | 3:1 | pass |
| Focus ring on selected header | light | `ul-focus` #4688EC | ul-unknown-tint = #EDEFF3 | 3.04:1 | 3:1 | pass |
| Focus ring on selected header | dark | `ul-focus` #8FB8F6 | ul-unknown-tint = #2A2C33 | 6.87:1 | 3:1 | pass |

### Controls

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Default button label (neutral bg) | light | `ul-text-subtle` #505258 | ul-surface + ul-neutral = #F0F1F2 | 6.91:1 | 4.5:1 | pass |
| Default button label (neutral bg) | dark | `ul-text-subtle` #A9ABAF | ul-surface + ul-neutral = #2B2B2E | 6.14:1 | 4.5:1 | pass |
| Default button label, hovered | light | `ul-text-subtle` #505258 | ul-surface + ul-pressed = #DDDEDD | 5.79:1 | 4.5:1 | pass |
| Default button label, hovered | dark | `ul-text-subtle` #A9ABAF | ul-surface + ul-pressed = #37373A | 5.16:1 | 4.5:1 | pass |
| Subtle button label, hovered | light | `ul-text-subtle` #505258 | ul-surface + ul-hover = #F0F1F2 | 6.91:1 | 4.5:1 | pass |
| Subtle button label, hovered | dark | `ul-text-subtle` #A9ABAF | ul-surface + ul-hover = #2B2B2E | 6.14:1 | 4.5:1 | pass |
| Primary button label | light | `ul-text-inverse` #FFFFFF | ul-brand-bold = #1868DB | 5.20:1 | 4.5:1 | pass |
| Primary button label | dark | `ul-text-inverse` #1F1F21 | ul-brand-bold = #669DF1 | 6.00:1 | 4.5:1 | pass |
| Primary button label, hovered | light | `ul-text-inverse` #FFFFFF | ul-brand-bold-hovered = #1558BC | 6.66:1 | 4.5:1 | pass |
| Primary button label, hovered | dark | `ul-text-inverse` #1F1F21 | ul-brand-bold-hovered = #8FB8F6 | 8.11:1 | 4.5:1 | pass |
| Input text | light | `ul-text` #292A2E | ul-input = #FFFFFF | 14.34:1 | 4.5:1 | pass |
| Input text | dark | `ul-text` #CECFD2 | ul-input = #242528 | 9.84:1 | 4.5:1 | pass |
| Input text, hovered | light | `ul-text` #292A2E | ul-input-hovered = #F8F8F8 | 13.50:1 | 4.5:1 | pass |
| Input text, hovered | dark | `ul-text` #CECFD2 | ul-input-hovered = #2B2C2F | 8.96:1 | 4.5:1 | pass |
| Input placeholder | light | `ul-text-subtlest` #6B6E76 | ul-input = #FFFFFF | 5.10:1 | 4.5:1 | pass |
| Input placeholder | dark | `ul-text-subtlest` #96999E | ul-input = #242528 | 5.36:1 | 4.5:1 | pass |
| Input border against panel | light | `ul-border-input` #8C8F97 | ul-surface = #FFFFFF | 3.24:1 | 3:1 | pass |
| Input border against panel | dark | `ul-border-input` #7E8188 | ul-surface = #1F1F21 | 4.22:1 | 3:1 | pass |
| Focus ring against panel | light | `ul-focus` #4688EC | ul-surface = #FFFFFF | 3.50:1 | 3:1 | pass |
| Focus ring against panel | dark | `ul-focus` #8FB8F6 | ul-surface = #1F1F21 | 8.11:1 | 3:1 | pass |
| Focus ring against sunken strip | light | `ul-focus` #4688EC | ul-surface-sunken = #F8F8F8 | 3.30:1 | 3:1 | pass |
| Focus ring against sunken strip | dark | `ul-focus` #8FB8F6 | ul-surface-sunken = #18191A | 8.68:1 | 3:1 | pass |
| Selected item text (See as, nav) | light | `ul-text-selected` #1868DB | ul-selected = #E9F2FE | 4.60:1 | 4.5:1 | pass |
| Selected item text (See as, nav) | dark | `ul-text-selected` #669DF1 | ul-selected = #1C2B42 | 5.20:1 | 4.5:1 | pass |
| Selected item text, hovered (switches to body text) | light | `ul-text` #292A2E | ul-selected-hovered = #CFE1FD | 10.81:1 | 4.5:1 | pass |
| Selected item text, hovered (switches to body text) | dark | `ul-text` #CECFD2 | ul-selected-hovered = #123263 | 8.11:1 | 4.5:1 | pass |
| Current status chip text (neutral) | light | `ul-text` #292A2E | ul-surface-sunken + ul-neutral = #EAEBEC | 12.01:1 | 4.5:1 | pass |
| Current status chip text (neutral) | dark | `ul-text` #CECFD2 | ul-surface-sunken + ul-neutral = #252627 | 9.73:1 | 4.5:1 | pass |
| Status lozenge: in progress | light | `ul-text-information` #1558BC | ul-surface-sunken + ul-information = #E9F2FE | 5.90:1 | 4.5:1 | pass |
| Status lozenge: in progress | dark | `ul-text-information` #8FB8F6 | ul-surface-sunken + ul-information = #1C2B42 | 7.03:1 | 4.5:1 | pass |
| Status lozenge: to do (on panel) | light | `ul-text-accent-gray` #505258 | ul-surface + ul-neutral = #F0F1F2 | 6.91:1 | 4.5:1 | pass |
| Status lozenge: to do (on panel) | dark | `ul-text-accent-gray` #A9ABAF | ul-surface + ul-neutral = #2B2B2E | 6.14:1 | 4.5:1 | pass |
| Status lozenge: done (on panel) | light | `ul-text-success` #4C6B1F | ul-success = #EFFFD6 | 5.81:1 | 4.5:1 | pass |
| Status lozenge: done (on panel) | dark | `ul-text-success` #B3DF72 | ul-success = #28311B | 8.87:1 | 4.5:1 | pass |
| Door label on selected door in strip | light | `ul-text` #292A2E | ul-available-tint = #E4F2EC | 12.43:1 | 4.5:1 | pass |
| Door label on selected door in strip | dark | `ul-text` #CECFD2 | ul-available-tint = #17302A | 9.03:1 | 4.5:1 | pass |
| "Verified by Jira" in strip caption (sunken) | light | `ul-text-subtlest` #6B6E76 | ul-surface-sunken = #F8F8F8 | 4.80:1 | 4.5:1 | pass |
| "Verified by Jira" in strip caption (sunken) | dark | `ul-text-subtlest` #96999E | ul-surface-sunken = #18191A | 6.16:1 | 4.5:1 | pass |

### Messages

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| "Jira disagrees" badge on hovered row | light | `ul-text-warning` #9E4C00 | ul-surface + ul-hover = #F0F1F2 | 5.32:1 | 4.5:1 | pass |
| "Jira disagrees" badge on hovered row | dark | `ul-text-warning` #FBC828 | ul-surface + ul-hover = #2B2B2E | 9.00:1 | 4.5:1 | pass |

### Controls

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Strip caption on sunken strip | light | `ul-text-subtle` #505258 | ul-surface-sunken = #F8F8F8 | 7.35:1 | 4.5:1 | pass |
| Strip caption on sunken strip | dark | `ul-text-subtle` #A9ABAF | ul-surface-sunken = #18191A | 7.66:1 | 4.5:1 | pass |
| Strip floor line against sunken strip | light | `ul-border-bold` #7D818A | ul-surface-sunken = #F8F8F8 | 3.68:1 | 3:1 | pass |
| Strip floor line against sunken strip | dark | `ul-border-bold` #7E8188 | ul-surface-sunken = #18191A | 4.51:1 | 3:1 | pass |
| Chevron / icon on panel | light | `ul-icon-subtle` #505258 | ul-surface = #FFFFFF | 7.81:1 | 3:1 | pass |
| Chevron / icon on panel | dark | `ul-icon-subtle` #A9ABAF | ul-surface = #1F1F21 | 7.15:1 | 3:1 | pass |
| Chevron / icon on hover | light | `ul-icon-subtle` #505258 | ul-surface + ul-hover = #F0F1F2 | 6.91:1 | 3:1 | pass |
| Chevron / icon on hover | dark | `ul-icon-subtle` #A9ABAF | ul-surface + ul-hover = #2B2B2E | 6.14:1 | 3:1 | pass |

### Messages

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Text on error message | light | `ul-text` #292A2E | ul-danger = #FFECEB | 12.59:1 | 4.5:1 | pass |
| Text on error message | dark | `ul-text` #CECFD2 | ul-danger = #42221F | 9.11:1 | 4.5:1 | pass |
| Error heading | light | `ul-text-danger` #AE2E24 | ul-danger = #FFECEB | 5.74:1 | 4.5:1 | pass |
| Error heading | dark | `ul-text-danger` #FD9891 | ul-danger = #42221F | 6.81:1 | 4.5:1 | pass |
| Danger text on panel (field error) | light | `ul-text-danger` #AE2E24 | ul-surface = #FFFFFF | 6.53:1 | 4.5:1 | pass |
| Danger text on panel (field error) | dark | `ul-text-danger` #FD9891 | ul-surface = #1F1F21 | 7.90:1 | 4.5:1 | pass |
| Text on warning message | light | `ul-text` #292A2E | ul-warning = #FFF5DB | 13.20:1 | 4.5:1 | pass |
| Text on warning message | dark | `ul-text` #CECFD2 | ul-warning = #3A2C1F | 8.64:1 | 4.5:1 | pass |
| "Jira disagrees" badge on panel | light | `ul-text-warning` #9E4C00 | ul-surface = #FFFFFF | 6.02:1 | 4.5:1 | pass |
| "Jira disagrees" badge on panel | dark | `ul-text-warning` #FBC828 | ul-surface = #1F1F21 | 10.50:1 | 4.5:1 | pass |
| Practice lozenge text | light | `ul-text` #292A2E | ul-warning = #FFF5DB | 13.20:1 | 4.5:1 | pass |
| Practice lozenge text | dark | `ul-text` #CECFD2 | ul-warning = #3A2C1F | 8.64:1 | 4.5:1 | pass |
| Text on information message | light | `ul-text` #292A2E | ul-information = #E9F2FE | 12.69:1 | 4.5:1 | pass |
| Text on information message | dark | `ul-text` #CECFD2 | ul-information = #1C2B42 | 9.15:1 | 4.5:1 | pass |
| Link on information message | light | `ul-link` #1868DB | ul-information = #E9F2FE | 4.60:1 | 4.5:1 | pass |
| Link on information message | dark | `ul-link` #669DF1 | ul-information = #1C2B42 | 5.20:1 | 4.5:1 | pass |
| Error icon on error message | light | `ul-text-danger` #AE2E24 | ul-danger = #FFECEB | 5.74:1 | 3:1 | pass |
| Error icon on error message | dark | `ul-text-danger` #FD9891 | ul-danger = #42221F | 6.81:1 | 3:1 | pass |
| Subtle button label on error message | light | `ul-text-subtle` #505258 | ul-danger = #FFECEB | 6.86:1 | 4.5:1 | pass |
| Subtle button label on error message | dark | `ul-text-subtle` #A9ABAF | ul-danger = #42221F | 6.17:1 | 4.5:1 | pass |
| Info icon on information message | light | `ul-text-information` #1558BC | ul-information = #E9F2FE | 5.90:1 | 3:1 | pass |
| Info icon on information message | dark | `ul-text-information` #8FB8F6 | ul-information = #1C2B42 | 7.03:1 | 3:1 | pass |
| Success flag text (after a move) | light | `ul-text` #292A2E | ul-available-tint = #E4F2EC | 12.43:1 | 4.5:1 | pass |
| Success flag text (after a move) | dark | `ul-text` #CECFD2 | ul-available-tint = #17302A | 9.03:1 | 4.5:1 | pass |
| Success flag check icon | light | `ul-available` #136652 | ul-available-tint = #E4F2EC | 5.97:1 | 3:1 | pass |
| Success flag check icon | dark | `ul-available` #6FCFAF | ul-available-tint = #17302A | 7.52:1 | 3:1 | pass |
| Empty-state door on sunken circle | light | `ul-text-subtle` #505258 | ul-surface-sunken = #F8F8F8 | 7.35:1 | 3:1 | pass |
| Empty-state door on sunken circle | dark | `ul-text-subtle` #A9ABAF | ul-surface-sunken = #18191A | 7.66:1 | 3:1 | pass |
| Spinner arc against panel | light | `ul-text-subtle` #505258 | ul-surface = #FFFFFF | 7.81:1 | 3:1 | pass |
| Spinner arc against panel | dark | `ul-text-subtle` #A9ABAF | ul-surface = #1F1F21 | 7.15:1 | 3:1 | pass |

### Controls

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Avatar initials (See as) | light | `ul-text` #292A2E | ul-input + ul-neutral = #F0F1F2 | 12.68:1 | 4.5:1 | pass |
| Avatar initials (See as) | dark | `ul-text` #CECFD2 | ul-input + ul-neutral = #303134 | 8.35:1 | 4.5:1 | pass |
| Radio, checked, against card | light | `ul-brand-bold` #1868DB | ul-surface = #FFFFFF | 5.20:1 | 3:1 | pass |
| Radio, checked, against card | dark | `ul-brand-bold` #669DF1 | ul-surface = #1F1F21 | 6.00:1 | 3:1 | pass |
| Radio, unchecked ring, against card | light | `ul-border-input` #8C8F97 | ul-surface = #FFFFFF | 3.24:1 | 3:1 | pass |
| Radio, unchecked ring, against card | dark | `ul-border-input` #7E8188 | ul-surface = #1F1F21 | 4.22:1 | 3:1 | pass |
| Radio help text, hovered option | light | `ul-text-subtle` #505258 | ul-surface + ul-hover = #F0F1F2 | 6.91:1 | 4.5:1 | pass |
| Radio help text, hovered option | dark | `ul-text-subtle` #A9ABAF | ul-surface + ul-hover = #2B2B2E | 6.14:1 | 4.5:1 | pass |
| Required asterisk | light | `ul-text-danger` #AE2E24 | ul-surface = #FFFFFF | 6.53:1 | 4.5:1 | pass |
| Required asterisk | dark | `ul-text-danger` #FD9891 | ul-surface = #1F1F21 | 7.90:1 | 4.5:1 | pass |
| Rule met/not met icons | light | `ul-available` #136652 | ul-surface = #FFFFFF | 6.89:1 | 3:1 | pass |
| Rule met/not met icons | dark | `ul-available` #6FCFAF | ul-surface = #1F1F21 | 8.79:1 | 3:1 | pass |
| Rule not met icon | light | `ul-hidden` #9C3F25 | ul-surface = #FFFFFF | 6.66:1 | 3:1 | pass |
| Rule not met icon | dark | `ul-hidden` #F0A487 | ul-surface = #1F1F21 | 8.12:1 | 3:1 | pass |

### Messages

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Skeleton block against panel (decorative, not measured as a mark) | light | `ul-skeleton` #F0F1F2 | ul-surface = #FFFFFF | 1.13:1 | n/a | decorative |
| Skeleton block against panel (decorative, not measured as a mark) | dark | `ul-skeleton` #2B2B2E | ul-surface = #1F1F21 | 1.17:1 | n/a | decorative |

### Audit table

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| Row text, hovered | light | `ul-text` #292A2E | ul-surface + ul-hover = #F0F1F2 | 12.68:1 | 4.5:1 | pass |
| Row text, hovered | dark | `ul-text` #CECFD2 | ul-surface + ul-hover = #2B2B2E | 9.06:1 | 4.5:1 | pass |
| Item link, hovered row | light | `ul-link` #1868DB | ul-surface + ul-hover = #F0F1F2 | 4.59:1 | 4.5:1 | pass |
| Item link, hovered row | dark | `ul-link` #669DF1 | ul-surface + ul-hover = #2B2B2E | 5.15:1 | 4.5:1 | pass |
| Secondary text, hovered row | light | `ul-text-subtle` #505258 | ul-surface + ul-hover = #F0F1F2 | 6.91:1 | 4.5:1 | pass |
| Secondary text, hovered row | dark | `ul-text-subtle` #A9ABAF | ul-surface + ul-hover = #2B2B2E | 6.14:1 | 4.5:1 | pass |
| Stuck count (metric) on panel | light | `ul-text` #292A2E | ul-surface = #FFFFFF | 14.34:1 | 4.5:1 | pass |
| Stuck count (metric) on panel | dark | `ul-text` #CECFD2 | ul-surface = #1F1F21 | 10.56:1 | 4.5:1 | pass |

### Brand mark

| Pair | Mode | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|---|
| logo.svg: cream catch/pivot on pine tile | light | `#F6F0E2` #F6F0E2 | #1E4D43 = #1E4D43 | 8.41:1 | 3:1 | pass |
| logo.svg: brass bar on pine tile | light | `#E2AE48` #E2AE48 | #1E4D43 = #1E4D43 | 4.72:1 | 3:1 | pass |
| logo.svg: pine tile against light panel | light | `#1E4D43` #1E4D43 | ul-surface = #FFFFFF | 9.55:1 | 3:1 | pass |
| logo-dark.svg: pine catch/pivot on cream tile | dark | `#1E4D43` #1E4D43 | #EFE6D2 = #EFE6D2 | 7.70:1 | 3:1 | pass |
| logo-dark.svg: deep brass bar on cream tile | dark | `#94600F` #94600F | #EFE6D2 = #EFE6D2 | 4.30:1 | 3:1 | pass |
| logo-dark.svg: cream tile against dark panel | dark | `#EFE6D2` #EFE6D2 | ul-surface = #1F1F21 | 13.26:1 | 3:1 | pass |
| icon-agent.svg: pine latch on brass | light | `#1E4D43` #1E4D43 | #E2AE48 = #E2AE48 | 4.72:1 | 3:1 | pass |
| icon-agent.svg: pine latch on brass | dark | `#1E4D43` #1E4D43 | #E2AE48 = #E2AE48 | 4.72:1 | 3:1 | pass |
| icon-agent.svg: brass square against panel | dark | `#E2AE48` #E2AE48 | ul-surface = #1F1F21 | 8.13:1 | 3:1 | pass |

243 pairs measured, 0 failures.
