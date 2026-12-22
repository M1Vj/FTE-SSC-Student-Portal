# FTE-SSC public design system

This folder is the source of truth for the Student Portal's visual
language. CSS supplies the foundations and layout patterns; `ProjectImage`
provides the shared photograph fallback. No additional package is required.

## Load order

[The root layout](../../app/layout.tsx) owns the global import order. The
example below shows the beginning of that list: tokens and motion come before
the first public styles, followed by shared controls and patterns. The root
layout then loads the remaining section, reference, responsive, and polish styles:

```tsx
import "../styles/globals.css";
import "../src/design-system/tokens.css";
import "../src/design-system/motion.css";
import "../styles/public-experience.css";
import "../styles/public-project-motion.css";
import "../src/design-system/components.css";
import "../src/design-system/patterns.css";
import "../src/design-system/events.css";
```

Do not import these files from a feature stylesheet. `tokens.css` defines the
foundations, `motion.css` adds scoped focus and opt-in interaction recipes, and
`components.css` provides the shared button treatment. `patterns.css` owns the
opening, editorial project layout, spending bars, adaptive officer roster, and
content-overflow rules. Feature rules should
consume these variables instead of adding another palette or timing scale.

## Composition

Use the spacing and hierarchy of a public ledger: an event-photo opening,
large readable type over a light fade, ruled project stories, and
compact portrait entries. Keep the royal-blue council identity visible.
Use scale to distinguish the lead project. The hero belongs to events, not a duplicate project card.

Each spending bar is one category button,
not a chart control paired with a duplicate filter. Make selected categories
unambiguous and keep exact receipt links in their rows. Inverse text and
background colors change together without a fade through low-contrast colors.

On phones, retain four visible project filters, reduce the financial ledger
to a two-column summary, and keep officer names beside their photographs.
Do not restore uniform desktop cards just to make every section look alike.

## Foundations

| Concern   | Source-of-truth variables                                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| Brand     | `--ds-brand-royal`, `--ds-brand-electric`, `--ds-brand-navy`, `--ds-brand-paper`, `--ds-brand-white`                       |
| Ink       | `--ds-ink-strong`, `--ds-ink-default`, `--ds-ink-muted`, `--ds-ink-subtle`, `--ds-ink-inverse`                             |
| Surfaces  | `--ds-surface-page`, `--ds-surface-base`, `--ds-surface-subtle`, `--ds-surface-muted`, `--ds-surface-inverse`              |
| Borders   | `--ds-border-default`, `--ds-border-subtle`, `--ds-border-quiet`, `--ds-border-strong`, `--ds-border-accent`               |
| Actions   | `--ds-action-primary-*`, `--ds-action-secondary-*`, `--ds-action-link-*`, `--ds-action-disabled-*`, `--ds-action-target-*` |
| Spacing   | `--ds-space-0` through `--ds-space-12`, `--ds-space-hairline`, `--ds-space-edge`                                           |
| Layout    | `--ds-layout-gutter`, `--ds-layout-max`, `--ds-layout-section-space*`, `--ds-layout-header-height*`                        |
| Type      | `--ds-type-family-*`, `--ds-type-display-*`, `--ds-type-heading-*`, `--ds-type-body-*`, `--ds-type-label-*`                |
| Edges     | `--ds-radius-control`, `--ds-radius-card`, `--ds-radius-panel`, `--ds-radius-pill`, `--ds-border-width-*`                  |
| Elevation | `--ds-shadow-none`, `--ds-shadow-subtle`, `--ds-shadow-floating`                                                           |
| Motion    | `--ds-motion-ease-*`, `--ds-motion-duration-*`                                                                             |

The visual anchor is royal blue `#03038A` with electric blue `#005AD4` on an
off-white paper surface. Structural panels use crisp 6px corners and borders;
3px photograph corners, 4px controls and true pills distinguish media and actions. Shadows are
limited to subtle separation and there is deliberately no glow token.

## Migration map

Replace legacy public variables in touched rules with these equivalents. Keep
the old names only while a coordinated migration is in progress; do not add
new usages of `--hds-*`, `--stripe-*`, or raw palette values.

| Existing variable                                                           | Replacement                                                                       |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `--public-ink`                                                              | `--ds-ink-strong`                                                                 |
| `--public-ink-body`                                                         | `--ds-ink-default`                                                                |
| `--public-muted`                                                            | `--ds-ink-muted`                                                                  |
| `--public-subtle`                                                           | `--ds-ink-subtle`                                                                 |
| `--public-blue`                                                             | `--ds-brand-royal`                                                                |
| `--public-electric`                                                         | `--ds-brand-electric`                                                             |
| `--public-deep-navy`                                                        | `--ds-brand-navy`                                                                 |
| `--public-paper`                                                            | `--ds-surface-page`                                                               |
| `--public-panel`                                                            | `--ds-surface-base`                                                               |
| `--public-rule` / `--public-hairline`                                       | `--ds-border-default`                                                             |
| `--public-rule-subtle` / `--public-hairline-subtle`                         | `--ds-border-subtle`                                                              |
| `--public-hairline-quiet` / `--public-border-quiet`                         | `--ds-border-quiet`                                                               |
| `--public-focus`                                                            | `--ds-focus-color`                                                                |
| `--public-filter-count-ink` / `--public-filter-count-surface`               | `--ds-filter-count-ink` / `--ds-filter-count-bg`                                  |
| `--public-filter-count-active-ink` / `--public-filter-count-active-surface` | `--ds-filter-count-active-ink` / `--ds-filter-count-active-bg`                    |
| `--public-radius`                                                           | `--ds-radius-card`                                                                |
| `--public-radius-lg`                                                        | `--ds-radius-panel`                                                               |
| `--public-btn-radius`                                                       | `--ds-radius-control`                                                             |
| `--public-btn-border-width`                                                 | `--ds-border-width-thin`                                                          |
| `--public-btn-primary-bg`                                                   | `--ds-action-primary-bg`                                                          |
| `--public-btn-primary-hover`                                                | `--ds-action-primary-bg-hover`                                                    |
| `--public-section-space-y`                                                  | `--ds-layout-section-space`                                                       |
| `--public-section-space-y-sm`                                               | `--ds-layout-section-space-compact`                                               |
| `--public-section-max-width`                                                | `--ds-layout-max`                                                                 |
| `--public-section-padding-x`                                                | `--ds-layout-gutter`                                                              |
| `--public-header-height`                                                    | `--ds-layout-header-height`                                                       |
| `--public-header-height-scrolled`                                           | `--ds-layout-header-height-scrolled`                                              |
| `--public-font-weight-*`                                                    | `--ds-type-weight-*` (including `light`, `regular`, `medium`, `semibold`, `bold`) |
| `--stripe-shadow-card` / `--stripe-shadow-sm`                               | `--ds-shadow-subtle`                                                              |
| `--stripe-shadow-float`                                                     | `--ds-shadow-floating`                                                            |
| `--stripe-shadow-glow`                                                      | Delete; no glow replacement exists                                                |

Example:

```css
.public-section {
  width: min(100%, var(--ds-layout-max));
  padding-inline: var(--ds-layout-gutter);
  color: var(--ds-ink-strong);
  background: var(--ds-surface-page);
}
```

## Interaction states

Motion is purposeful and opt-in. Add one `data-motion` recipe to the element
whose state changes; do not animate a whole section by default.

| Recipe                     | Use                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `data-motion="lift"`       | A quiet 1px hover lift for a clearly interactive surface.                                 |
| `data-motion="press"`      | A 1px pressed response on a button-like control.                                          |
| `data-motion="selection"`  | Category, project, or tab selection with transform, border, and surface changes.          |
| `data-motion="disclosure"` | Color and border feedback for an expanded control; content remains available immediately. |

Managed dialogs keep the existing `ResponsiveDialog` lifecycle rather than
using a generic opacity animation recipe.

The default focus ring is electric blue, 3px wide, with a 3px offset. Dark
surfaces should use `--ds-focus-color-on-dark` when the local component owns a
custom focus rule. `prefers-reduced-motion: reduce` removes transforms and
collapses transitions to an effectively immediate state. No
recipe changes scroll position, delays content discovery, or relies on hover
alone.

## Buttons

Use the shared button classes on actions that need the public visual language:

```html
<a class="ds-button ds-button--primary" href="#funds" data-arrow>
  See spending <span class="ds-button__arrow" aria-hidden="true">→</span>
</a>
```

`ds-button--primary` and `ds-button--secondary` use a 48px minimum hitbox;
`ds-button--quiet` is for low-emphasis links and still keeps the 44px base
target. The selectors are scoped to `.public-experience`, so existing
feature-specific classes remain the semantic hooks. A pending action should
set `disabled` (or `aria-disabled="true"` when it must remain focusable),
`aria-busy="true"`, and an honest label. `aria-disabled` does not block
activation by itself; the owning handler must prevent the action. Empty states
should explain why an action is unavailable rather than rendering a blank or
unlabeled control.

## Do / don't

- **Do** use semantic tokens and real content hierarchy; let status text and
  labels carry meaning alongside color.
- **Do** keep controls at least 44px tall/wide, preserve visible focus, and
  provide keyboard equivalents for pointer selection.
- **Do** use the 6px editorial edge for structural cards and sections; reserve
  pills for statuses and compact controls.
- **Don't** add purple gradients, generic glows or tilt effects, custom cursors,
  particles, scroll hijacks, or fade-up choreography. The owner-requested event
  slideshow is the only automatic motion; retain its pause and reduced-motion controls.
- **Don't** lower text opacity to create hierarchy or hide canonical content
  while waiting for animation.
- **Don't** introduce a second spacing, type, color, or easing scale in a
  feature stylesheet.

## Component inventory

| Surface              | Current public hooks                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Shell and navigation | `.public-experience`, `.public-site-header`, `.public-nav`, `.public-navigation-fallback`, `.skip-link`                |
| Opening composition  | `.council-opening`, `[data-event-hero]`                                                                                |
| Student services     | `#services`, `.service-tile`                                                                                           |
| Projects             | `[data-project-gallery]`, `.public-project-gallery-grid`, `.public-project-gallery-card`, `.public-project-story-link` |
| Spending             | `.funds-overview-panel`, `.spending-list`, `#bar`, `.funds-explorer`                                                   |
| Documents            | `.public-documents-section`, `.public-documents-tab`, `.public-document-library-row`, `.public-documents-more`         |
| Council              | `#officersRail`, `[data-officer-card]`, attendance controls and dialogs                                                |
| Feedback             | `#feedback`, `#public-feedback-dialog`, `#feedbackForm`                                                                |
| Document metadata    | `.public-document-viewer-dialog`, `.responsive-dialog`                                                                 |
| Shared actions       | `.public-experience .ds-button`, `.ds-button--primary`, `.ds-button--secondary`, `.ds-button--quiet`                   |

Use the existing hooks and data relationships. The design system supplies
foundations and state treatment; feature styles remain responsible for layout,
content, and term-scoped behavior.

## Content patterns

- **Opening:** event photographs fill the hero behind a light text-side fade
  and dark lower fade. Keep the event title right-aligned with its article link.
  Advance every 6.5 seconds; stop on focus, hover, hidden tabs or reduced motion.
  Provide previous/next and play/pause. Hide controls for one event; show a plain
  typographic opening for none. Event titles and links follow the selected semester.
- **Projects:** one lead story and compact adjacent stories. Filters preserve
  term context. One or two results use simpler layouts; additional results
  continue in reading order rather than squeezing into a rail.
- **Spending:** each category is a native button with an exact total and
  proportional bar. Selection opens that category's expenses inside the list and
  filters the CSV.
  Omit proportions when totals are zero or include negative adjustments.
- **Officers:** render the appointment list, not four fixed slots. The roster
  is one grid that shows everyone: six columns on desktop, three on tablets,
  two on phones.
  Keep names and roles visible; disclose contact details inline and attendance
  in the existing accessible dialog. Bind photographs to the person, never the
  array index. Missing or failed photographs use initials, not another face.
- **Evidence:** spending rows link to the exact receipt in Documents. Only the
  document library opens the file; do not add a second finance viewer.
- **Variable data:** allow long labels and full currency amounts to wrap. Keep
  cents, distinguish missing values from zero, and show no percentage when no
  meetings exist. Do not truncate names or assume that counts match fixtures.

## Applying research

The September 5, 2026 review used v0's design-system guidance and Nielsen Norman
Group's carousel research. The useful practices here are a single applied set
of tokens and components, explicit interaction states, a readable project index,
and direct routes from financial summaries to their evidence. A screenshot or a single prompt cannot
validate keyboard use, variable data, or file navigation. See
`docs/public-ui-design-contract.md` for sources and acceptance criteria.

## Acceptance checklist

- [ ] New public values use a `--ds-*` token; no second palette, type, spacing, or easing scale.
- [ ] Interactive controls meet the 44px minimum target (48px for prominent actions) and expose keyboard focus.
- [ ] Disabled and pending states are explicit, labelled, and never simulated with text opacity.
- [ ] Motion is opt-in, finite, reduced-motion safe, and never delays content or hijacks scrolling.
- [ ] Status text, contrast, term boundaries, and document deep links remain truthful.
