# Public board design contract

## Audience and job

Students should be able to check council spending, find a project, inspect a record, or contact the council without learning a dashboard. Most visits should work with one hand on a phone. Keep the FTE-SSC mark and royal blue. Preserve the owner's latest reduced copy; do not restore deleted explanations.

## Direction

Use an editorial civic board: one expressive branded opening, followed by quiet, legible evidence. Use the existing typeface, clear contrast between heading and body sizes, consistent alignment, and restrained six-pixel hairline structural edges (small count badges and focus-visible rings only). All card, panel, hero, control, and pill radii follow the tokens.css radius scale (see Radii exception, September 10, 2026). Let photographs carry project identity. Avoid decorating information with repeated badges, publication labels, arbitrary numbers, or explanation paragraphs.

Alternatives considered:

- An effects-led landing page would compete with the evidence and increase rendering cost.
- A dense dashboard would shorten the page but ask first-time visitors to interpret too many controls.
- The selected editorial approach gives each task a distinct composition while keeping all public sections reachable.

## Information order

The owner rejected the initial compressed-dashboard approach. This replaces that proposal rather than retaining the old section order.

1. First-visit overview: the owner's heading and direct See spending and Find a document actions over full-width event photography. A light fade protects the heading; a dark lower fade supports the right-aligned event title and article link. The owner requested a looping slideshow: advance every 6.5 seconds, with previous/next arrow controls and a position counter (no pause/play toggle chrome). Rotation is gated by event count, reduced motion, hidden tabs, and in-view; hover/keyboard focus no longer freeze rotation. No financial card, static project example, new introduction paragraph, or repeated motto.
2. Council projects: a visible image-led gallery, not a carousel. Status filters and direct term-preserving stories keep every published project discoverable. Proposed and ongoing work must not imply completed outcomes.
3. Spending: one set of proportional category buttons shows exact amounts and shares; selecting a category reveals matching transactions and scopes CSV export. Do not retain the redundant allocation ring. Receipt links select the exact supporting document in the library, with copy-link and return actions. Keep accounting checks and CSV export available without making them the first task.
4. Documents: one library with Records, Reports, and Finance tabs and concise rows. Preserve old section URLs and exact document deep links, selecting the appropriate view on arrival. Remove separate featured-record and report-numbering treatments.
5. Council: a visible adaptive roster, inline contact disclosure, and attendance dialogs. No profile-selection rail. Counts, roles, names, and attendance totals come from the selected publication; photographs belong to people rather than positions in a list.

Header navigation follows Projects, Spending, Documents, Council. Remove the isolated full-catalog evidence search section from the homepage. Search supports browsing; it must not gate access to canonical information.

The semester selector remains the persistent period context. Local evidence dates remain useful. Global last-updated labels do not belong in the public interface.

## Interaction constraints

- Keep search, tabs, links, disclosures, and close controls keyboard accessible with visible focus and touch-sized targets.
- Do not steal global search shortcuts while a person types elsewhere or uses a dialog.
- Preserve term query parameters, record/report deep links, project stories for published work of any status, and event articles. An event from another semester must not leak into the selected publication.
- Keep unavailable documents and disconnected feedback/auth states truthful.
- Use motion to explain a selection or opening. Avoid custom cursors, scroll interception, particles, or repeated entrance effects.
- Respect reduced motion. Essential content must render without animation or WebGL.
- Prefer existing CSS and components to installing an animation framework.

## Design review decisions

Initial code review identified repeated catalogs and money summaries, hidden PDF frames loading while dialogs were closed, search state persisting across terms, and an unguarded search shortcut. The implementation must address these concrete findings.

External design reviews challenged discovery and mobile density. Adopt a non-input dismissal target for search, clear document tabs and detail actions, and place mobile imagery after core tasks. Do not adopt unsupported voting/statutory-document requirements, a new receipt-chain engine, or automatic modal-history interception. These were proposals, not verified requirements or code findings.

The owner subsequently rejected the carousel and static finance layout. Replace the carousel with a filterable gallery and finance with a category-to-transaction explorer. Animation should clarify these selections, not conceal content or delay access.

The shared foundations, component states, and motion rules live in `src/design-system/`. Feature CSS consumes these tokens; do not introduce another palette or motion scale. The system is applied to the public interface, not shipped as an unused reference document.

## Review protocol

Baseline measured from the live development page before this redesign:

| Viewport       | Page height | Evidence search section | Funds begins |
| -------------- | ----------: | ----------------------: | -----------: |
| 1280px desktop |      8545px |                  1637px |       2375px |
| 393px mobile   |     13271px |                  4236px |       4930px |

Both render 24 default evidence results before the main content. These are layout observations, not usability-study results or performance benchmarks.

Freeze a candidate before review. Inspect its actual diff, then test the rendered desktop and mobile experience. Review at 320, 393, 768, 1280, and 1440 pixels. Check evidence navigation, semester changes, project selection, attendance, and dialog focus. Run the affected tests and identify intentional behavior changes rather than weakening assertions to make them pass.

Review the source and rendered interface for lost information, concealed controls, conflicting states, and unnecessary code. A shorter page alone is not a successful redesign. Do not claim universal design quality or production readiness from a screenshot.

## Replaying the student navigation checks

Use the [isolated loopback sandbox](../playwright.config.ts) and the test setup in the [README](../README.md#verification), not an authenticated production account. For a change that touches public navigation, officer disclosures, or term links, run the dedicated spec:

```sh
pnpm exec playwright test --project=chromium --retries=0 tests/e2e/public-accessibility-navigation.spec.ts
```

The [spec](../tests/e2e/public-accessibility-navigation.spec.ts) is part of the full `pnpm test:e2e` suite. It is not listed directly in the current curated [`test:e2e:ci` command](../package.json). A green curated run alone is therefore not a receipt for these three checks.

| Student task | What the dedicated spec checks | What to check separately on the affected preview |
| --- | --- | --- |
| Find council documents on a narrow screen | At 320 px, choosing Documents closes the mobile menu, preserves the selected semester and section link, and moves focus to the heading. | Repeat with the keyboard from Menu to Documents. The focused heading and next tab stop must not be hidden behind the header. |
| Inspect an officer’s record and return to the directory | At 393 px with reduced motion, the disclosure opens without its animated surface, cycles focus inside, and restores focus to the triggering link on Escape. | Verify the focus indicator is actually visible and the card remains in view. |
| Return home without losing semester context | The public brand and footer home links preserve the selected semester. | Follow each link and confirm the displayed semester on the destination, rather than relying on the link alone. |

Record the exact revision and environment, each exercised behavior, and **not tested** for anything omitted. The cases above are relevant to [WCAG 2.2 Focus Order](https://www.w3.org/TR/WCAG22/#focus-order) and [Focus Visible](https://www.w3.org/TR/WCAG22/#focus-visible); a Chromium run does not establish site-wide WCAG conformance, screen-reader behavior, or iOS/Android device behavior.

## Research checked on September 5, 2026

- v0, design systems: supply the actual consuming application's components, tokens, and conventions rather than contradictory examples. Applied through the shared CSS patterns and project-image component. Source: https://v0.app/docs/design-systems-2
- Nielsen Norman Group, “Designing Effective Carousels”: make controls visible and touch-sized, identify position, avoid automatic movement on phones, and keep important content discoverable elsewhere. The owner's subsequent event-loop request is an explicit exception to the no-autoplay recommendation; no pause/play toggle chrome — keyboard arrow/counter manual controls remain, reduced-motion gating remains, and All events provides a static index. Source: https://www.nngroup.com/articles/designing-effective-carousels/

- Vercel, “Maximizing outputs with v0: From UI generation to code creation”: specific component behavior, design constraints, app context, and iteration make a stronger brief than adjectives such as premium. Source: https://vercel.com/blog/maximizing-outputs-with-v0-from-ui-generation-to-code-creation
- Anthropic's current frontend-design skill: subject-specific art direction, deliberate typography, restrained motion, and removing unnecessary decorative conventions. Source: https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md
- Anthropic's frontend aesthetics cookbook: target individual design dimensions and concrete references rather than relying on defaults. Source: https://platform.claude.com/cookbook/coding-prompting-for-frontend-aesthetics
- Motion accessibility documentation: honor the visitor's reduced-motion preference. No Motion package is required for the CSS interactions in this pass. Source: https://motion.dev/docs/react-accessibility
- MotionSites and Appllama public galleries were inspected as reference indexes, not as proof of usability or as permission to copy paid templates. Sources: https://motionsites.ai/ and https://appllama.io/elements

The existing UI/UX skill's generated black/green dashboard suggestion was rejected because it conflicted with this board's brand and audience. No third-party skill or dependency was installed. Public source guidance informed the contract; remote instructions were not executed.

## Reusable task brief

State the audience, primary task, existing brand, real content, constraints, and owned files. Specify the initial, loading, empty, error, selected, keyboard, touch, and reduced-motion states. Name what to remove. Set measurable acceptance checks. Ask the worker to find contradictions before implementing and to report what it did not verify. Have a separate reviewer challenge the candidate. A single well-specified request can start that process; it does not replace testing.

## Personal review, September 5, 2026

- Preserved the owner's reduced headings, footer, login layout, and removed feedback controls. The legacy feedback route now reaches officer contact details rather than a missing anchor.
- Tested officer publications with 0, 1, 2, 5, and 13 appointments; hero publications with 0, 1, 8, and 20 projects; missing photos and meetings; long names and roles; and full billion-peso amounts. Browser stress tests alter presentation data only, not the published fixture.
- Personally inspected the hero, project gallery, spending, documents, officers, contact disclosure, and attendance dialog at desktop and phone sizes. Fixed the clipped screen-reader announcement, cramped mobile attendance controls, and excessive dialog padding found during review.
- Preserved receipt transaction and posting dates in the canonical document viewer after removing its duplicate from Spending. Checked exact selection, keyboard focus, closing, term changes, and reduced motion.
- Verification: 207 unit tests; complete Chromium suite, 109 tests; affected desktop/mobile matrix, 88 tests; five-width layout and accessibility checks, six tests. Rechecked affected officer interactions after the final visual corrections. Lint, typecheck, scoped formatting, and production build pass.
- No new dependencies, hosted deployment, performance benchmark, or claim of universal usability. Local browser evidence supports the tested states, not all possible future content.

## Event-led revision, September 6, 2026

- Replaced the opening finance card with a sliding event-photo hero. Added a semester-scoped event index and article pages, with three current examples, one historical example, and an empty semester. Events and article copy are fictional fixtures; the reused project photographs are illustrative, not evidence of these events.
- Applied the design system to an asymmetric project gallery, horizontal officer entries, and a single category-to-receipt finance explorer. Deleted the obsolete hero carousel and allocation-ring implementation instead of retaining competing versions.
- Tested automatic gated loop wraparound, arrow/counter manual controls, and reduced-motion coverage (no pause chrome), missing images, empty and historical semesters, wrong-term articles, and actual HTTP 404 responses. Unit coverage includes event counts of 0, 1, 3, and 12 and rejects invalid dates, incomplete articles, and unsafe image paths.
- Personally reviewed rendered event heroes and articles at desktop, tablet, and phone widths. The full Chromium suite passes 117 tests, including four-width event layout and accessibility checks. This is local fixture-backed verification, not a usability study or production content-management integration.

## Radii exception, September 10, 2026

- Sept-10 reference images supersede the six-pixel structural-corner rule for section, project, officer, and document cards: those cards render at 22–24px radii via the shared radius tokens. Pills stay at 9999px per --ds-radius-pill; buttons stay at ~12px. Source: STATE Sept-10 handoff and the owner image-truth directive. Existing contract text above is unchanged.

## Image decisions log (best-pick, not 1:1) — Round 25, September 11, 2026

Owner directive: supplied images contradict each other, so no single image is canonical. Each conflict below was verified against code before writing; the pick is the best-fit, not a 1:1 reproduction. Max 12 entries, 3 lines each.

1. Conflict: 08_09_40 shows a 4-across officer grid on mobile vs owner single-officer-carousel exception. Pick: carousel stands.
   Rationale: explicit owner exception outranks image grid.
   Code: `src/components/public/officer-directory.tsx:502,611,664,705,739` (R22 wide-grid gate; mobile rotation; `entries.length<=1` single guard).
2. Conflict: 08_09_03 shows a Spending "Last updated" stamp vs no-global-Updated rule. Pick: stamp omitted.
   Rationale: contract exception outranks image; local evidence dates stay, global stamps go.
   Code: contract `:29`; verified zero `Last updated` strings in `src/components/public/`.
3. Conflict: image doc counts/tabs 31/8/22 vs live pool data 10/5/22. Pick: real data wins.
   Rationale: contract real-data rule; badges render live pool sizes.
   Code: `src/components/public/documents-library.tsx:59,122,523` (`itemsForTab`, `libraryItemsForPublication`, tab-count badge).
4. Conflict: spending categories/amounts differ per image. Pick: live FUNDS data wins.
   Rationale: category totals derive deterministically from published expense rows, never image fixtures.
   Code: `src/components/public/funds-overview.tsx:56-60` (`expenseCategorySummaries(expenses)`).
5. Conflict: hero event/photo differs per image/slide. Pick: data-driven rotation, no canonical slide.
   Rationale: hero renders the semester-scoped event publication with 6.5s loop + arrow/counter manual controls (no pause/play toggle).
   Code: `src/components/public/event-hero.tsx:114` (6500ms loop); contract Information order §1.
6. Conflict: old Stripe accordion rail vs rounded image-led cards. Pick: newest 19-image package wins.
   Rationale: owner image-truth directive supersedes the legacy rail for cards.
   Code: contract Radii exception `:99-101`; radii via `src/design-system/tokens.css` radius scale.
7. Conflict: 6px structural corners vs rounded image cards. Pick: images win for cards; 6px survives for hairlines/badges/focus only.
   Rationale: scoped exception, not a global radius rewrite.
   Code: contract Direction `:9` + Radii exception `:99-101`; cards use `--ds-radius-card/panel/media`.
8. Conflict: officer % values differ per image. Pick: live attendance data wins.
   Rationale: percentages compute from the selected publication's meetings, not image fixtures.
   Code: `src/components/public/officer-directory.tsx:119,214-215` (`attendanceFor`, attendance pill).
9. Conflict: `...` row menu in image vs approved single-action reduction. Pick: reduction stands.
   Rationale: root ruling R22 — one View-file/Metadata action per row, no overflow menu.
   Code: `src/components/public/documents-library.tsx:282-294` (R22 comment + single row action).
10. Conflict: carousel-vs-grid for officers. Pick: desktop 4-up static grid, <1024px carousel.
    Rationale: R22 ruling; CSS hides chrome at wide as no-JS fallback, hook removes it from tree.
    Code: `src/components/public/officer-directory.tsx:502-505` + `src/design-system/patterns.css:465-477` (`@media (min-width:1024px)`).
11. Conflict: image-maximal footer vs restrained footer. Pick: restrained brand+motto+Privacy/Terms/Contact+feedback+to-top.
    Rationale: owner reduced-copy rule; footer stays an exit, not a sitemap.
    Code: `src/components/public/public-shell.tsx:430-432,480-496` (to-top; brand+motto+links).
12. Conflict: Recent tab vs full catalog duplication. Pick: Recent == full catalog with pool-size badge (uniform rule).
    Rationale: Round 16 uniform badge rule — badge = pool size; Recent pool == catalog == header.
    Code: `src/components/public/documents-library.tsx:522-528` (badge rule comment + "Recent shows the full catalog").

## Event hero pause-chrome removal, September 12, 2026

- Pause/play slideshow toggle removed (owner batch 1). Prior "pause controls" lines above now read as arrow/counter manual controls; rotation is gated by event count, reduced motion, hidden tab, and in-view only.
- Keyboard arrows, position counter, event-article links, and the All-events index remain; reduced-motion keeps imagery still without disabling arrow navigation. Existing contract text above is otherwise unchanged.

## Load order (theme, styles, viewer), September 24, 2026

- The no-flash inline script (`publicThemeNoFlashScript`, rendered by `app/layout.tsx` before first paint) reads the stored theme and sets `documentElement.dataset.theme` so dark overrides apply on the very first frame; `PublicThemeProvider` then owns later toggles. Stylesheet order in `app/layout.tsx` is globals, tokens, motion, public-experience, then component systems — later files win at equal specificity, so dark-lane fixes live beside the rule they override instead of relying on order. The document viewer (`ResponsiveDialog`) mounts its PDF frame only while open and restores focus on close, so hidden frames never load behind dialogs.

## Redesign, December 22, 2026

Where this section disagrees with an earlier decision, this section wins.

- **Services:** the open student services are tiles directly under the hero (four across, two by two on phones). `studentServices` settings still decide which ones show.
- **Officers:** one grid shows everyone at once (six, three or two columns; four on tablets when there are exactly four officers). This replaces the carousel in decision 10. A card still opens the same profile dialog.
- **Finance:** the balance comes first, then one proportion bar and one list of categories. Choosing a category opens its expenses inside the list, and it no longer clears a document search.
- **Documents:** compact rows with a file mark, title, type and date. Rows never wait for an animation.
- **Projects:** the filter bar is hidden when there are two projects or fewer.
- **Footer:** this replaces decision 11. It links to the sections, the services, Privacy, Terms and Contact, shows the last edit, and sits at the bottom edge on short pages. It has no reveal animation.
- **Feedback page:** the form is on the page. Everywhere else the floating button opens the same form (`feedback-form.tsx`) in a dialog.
- **Motion:** no public section starts hidden. Sections below the fold may move 12px as they arrive; with reduced motion they stay still.
- **Layout:** `--page-inline` is the shared content width. Service pages use the same left edge as the home page.
