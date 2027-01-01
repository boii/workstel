# UI rules (UI)

How to read these rules: [README.md](README.md). They cover every module, Users, Settings, the audit pages and the sign-in page. Lists, buttons, dialogs and forms: [components.md](components.md). Start a new page from `src/modules/_template`, which follows these rules.

## Foundations

- **UI-01 · MUST** — Preserve the approved desktop and mobile visual baseline. Keep Vue, TypeScript, Vite and Vuetify with the global theme: Quicksand for the UI, Noto Sans in tables, MDI icons, 6px corners, white cards on #F2F5F8. Discuss a large change to navigation or visual language with the owner first. `[manual]`
- **UI-02 · MUST** — Add no sidebar, marketing banner, decorative animation, duplicate header or fabricated metric. `[manual]`
- **UI-03 · MUST** — Use the shared thin header on desktop. On phones use one column, with the navigation under the top header row. `[manual]`
- **UI-04 · MUST** — Write styles with the `:root` tokens in `src/styles.css`, not as literals. `[auto: styles:check, for most values]`

| Value                       | Token                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Font size, weight           | `--workstel-font-*`, `--workstel-weight-*`                                                                                  |
| Line height, letter spacing | `--workstel-leading-*`, `--workstel-tracking-*`                                                                             |
| Spacing, corners, shadow    | `--workstel-space-*`, `--workstel-radius-*`, `--workstel-shadow-*`                                                          |
| Icon size                   | `--workstel-icon-*`, as `v-icon size="var(--workstel-icon-sm)"`                                                             |
| Height                      | `--workstel-touch-target`, `--workstel-link-target`, `--workstel-control-*`, `--workstel-row-*`, `--workstel-header-height` |
| Stacking                    | `--workstel-z-*`                                                                                                            |
| Colour                      | the text, avatar, status and surface tokens; `rgb(var(--v-theme-primary))` for the primary colour                           |
| Deliberate exception        | a comment `token-exempt: <reason>` on the same line or the line above; it works for every rule marked `styles:check`        |

- **UI-05 · MUST** — Add no breakpoint of your own. How: phone layout at 680px, the narrow list row at 760px, the smallest phones at `max-width: 359px`; in script, `usePhone()` from `src/shared/breakpoints.ts`. A toolbar inside `ModulePage` may use a 720px container query. The shared styles also switch at 1200px, 1050px and 760px (header) and at container widths of 400px (toolbars) and 560px (`stack-table`). `[auto: styles:check, for media queries in feature code]`

## Colour

- **UI-06 · MUST** — Give text a contrast of at least 4.5:1, including placeholders (`--workstel-placeholder-text`), counts, chips and text on buttons. Except: disabled controls. `[auto: npm test, for the text tokens only]`
- **UI-07 · MUST** — Use #0096C7 (`rgb(var(--v-theme-primary))`) only for icons, tab lines, borders, focus rings and tints. It reaches 3.39:1 with white, so it is never small text and never sits behind it. `[manual]`
- **UI-08 · MUST** — Use `--workstel-primary-fill` (#007DA6) behind small white text, such as filled buttons and count badges; the theme already applies it to `color="primary"` buttons. Use `--workstel-primary-text` (#006F8F) for primary-toned text on light surfaces. `[manual]`
- **UI-09 · MUST** — Never use colour alone for a meaning; add text or an icon. `[manual]`
- **UI-10 · MUST** — Map every module status to one of these five tones, with `--workstel-<tone>-bg` and `--workstel-<tone>-text`. Use `list-row-chip` for the chip in a row; chips are tints without a border. `[manual]`

| Tone    | Meaning                                  | Examples                                    |
| ------- | ---------------------------------------- | ------------------------------------------- |
| success | Done, passed or good                     | Won, Passed, Finished                       |
| warning | Needs attention soon                     | Low stock, Due today, Paused                |
| danger  | Blocked, failed, overdue or out          | Out of stock, Overdue, Failed               |
| info    | In progress                              | Cleaning in progress, Proposal, Negotiation |
| neutral | Not started, or closed without a problem | Lead, Not started, Lost, Archived           |

## Page layout

- **UI-11 · MUST** — Build pages with `ModulePage`, in this order: back link, title with the record count under it, heading actions, demo notice, summary tiles or a running-task banner, tabs and toolbar, content, Load more. `[manual]`
- **UI-12 · MUST** — Give a page one filled primary action, last in the heading; other heading actions are text or icon buttons before it. Except: Room Turnaround has none, because the room tile is the action, and My attendance has it in the card. `[manual]`
- **UI-27 · MUST** — On phones, show at most two secondary actions in the heading. With more, show the first one and put the rest in one `ActionMenu`. `[manual]`
- **UI-13 · MUST** — Leave the primary action out when the page has nothing to create or the person has no permission. `[manual]`
- **UI-14 · MUST** — Give the primary action `class="module-primary-action"`, once per page. On phones it sits in the heading while the heading is on screen. Once the heading scrolls away it floats at the bottom right as a 52px round icon, and shows its label on keyboard focus. `[manual]`
- **UI-15 · MUST** — Choose an icon for it that is clear on its own: plus for adding, a specific icon for anything else. `[manual]`
- **UI-16 · MUST** — Keep the floating action's reserved space below the page footer, so the end of the list and the version line stay free. It may cover a row's icon menu only until the list moves a little, and never a labelled row action while it is round. `[manual]`

## Screen sizes

- **UI-17 · MUST** — Check every page and dialog at 320, 390 and 1280px, in English and Indonesian. `[manual]`
- **UI-18 · MUST** — Never let the page scroll sideways. Except: a dense table may scroll inside a labelled region. `[manual]`
- **UI-19 · MUST** — Let labels, tabs, chips and buttons wrap or fit; never cut them off. A search placeholder fits at 390px; at 320px it may end in an ellipsis if the first words still say what is searched. `[manual]`
- **UI-20 · MUST** — Wrap long names from people with `overflow-wrap: anywhere`. `[manual]`
- **UI-21 · MUST** — Make buttons, icon buttons, fields and selects at least 44px high on phones and coarse pointers (`--workstel-touch-target`). Fields stay 40px with a mouse. `[manual]`
- **UI-28 · MUST** — Give a text link or text-only button the same 44px touch area on phones and coarse pointers. Except: 24px (`--workstel-link-target`) is enough inside a sentence, or when a 44px control in the same row or in the record's details opens the same thing. `[manual]`

## Keyboard, focus and motion

- **UI-22 · MUST** — Make everything work with a keyboard, with a visible focus ring. `[manual]`
- **UI-23 · MUST** — Close a dialog with Escape and return the focus to the control that opened it. `[manual]`
- **UI-24 · MUST** — Give icon buttons, tabs, lists and fields without a visible label an accessible name in the reader's language. `[manual]`
- **UI-25 · MUST** — Register no keyboard shortcuts in a page; the shell owns them. `[manual]`
- **UI-26 · MUST** — Respect reduced motion: the state changes without animation. `[manual]`
