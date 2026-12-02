# Design system: Threadline

Threadline is designed as an authored reading dossier rather than a social feed clone or analytics dashboard. Restraint, clear typographic hierarchy, hairline rules over boxed cards, and calm colour separation carry the page.

## Typography

- **Post prose:** `Literata` (variable optical size, weights 400 to 600, italic, latin subset, `display=swap`), chosen for sustained screen reading.
  - Original post: `18.5px` (`18px` on mobile), line-height `1.62`, measure capped at `66ch`.
  - Direct replies and quote posts: `16px`, line-height `1.58`, measure capped at `66ch`.
  - Nested replies: `15.5px`, line-height `1.56`, with a compact byline (`24px` avatar, `13px` display name, `12px` handle and timestamp link).
- **Interface and metadata:** `IBM Plex Sans` (weights 400, 500, 600, latin subset, `display=swap`) with `font-variant-numeric: tabular-nums lining-nums` for counts, timestamps, and quote ranks. All metadata sits at `12px` or larger in `--ink-secondary` (`7.62:1` on light page, `8.38:1` on dark page).
- **Avoided patterns:** no Inter, no all-caps eyebrows, no decorative monospace, and no middle-dot metadata chains.

## Colour palettes

Both themes are deliberate and high contrast, selected automatically via `prefers-color-scheme` and switchable manually (persisted in `localStorage` under `threadline:theme`).

### Stone Linen (light)

Cool stone paper with a faint green cast rather than clinical white or warm cream.

| Token | Hex | Role | Measured contrast vs page |
|---|---|---|---|
| `--bg-page` | `#eef1ee` | Page paper | baseline |
| `--bg-surface` | `#f7f9f7` | Top bar, original post band, form surfaces | subtle lift |
| `--bg-well` | `#e5eae6` | Inline quote-reply well and nested quote embeds | subtle recess |
| `--bg-well-hover` | `#dce3de` | Hover tint for quiet rail buttons | interactive |
| `--ink-primary` | `#18201c` | Primary prose and headings | 14.62:1 (15.72:1 on surface) |
| `--ink-secondary` | `#434e48` | Secondary copy, handles, timestamps, counts, quote ranks, status notes | 7.62:1 (8.19:1 on surface, 7.12:1 on well) |
| `--ink-muted` | `#5a6660` | Input placeholders and search icon | 5.27:1 |
| `--rule` | `#d2dad4` | Hairline post separators | structural |
| `--rule-strong` | `#b8c3bb` | Section dividers and nested thread rails | structural |
| `--accent` | `#1b5696` | Editorial cobalt for links, focus rings, progress line | 6.55:1 (5.95:1 on accent-soft) |
| `--accent-soft` | `#dce7f3` | Active filter tint and text selection background | highlight |
| `--reply-pine` | `#1d6652` | Direct replies section rule, split bar, author badge | 6.00:1 |
| `--reply-pine-soft` | `#d7e8e1` | Root author reply badge tint | semantic |
| `--quote-sienna` | `#8c4b1c` | Quote posts section rule, split bar, reply well edge | 5.88:1 |
| `--quote-sienna-soft` | `#efe2d4` | Quote accent tint | semantic |
| `--mark-bg` | `#f1d483` | Search match highlight (`<mark>` with `#18201c` ink) | highlight |
| `--error` | `#a82419` | Error status copy and borders | status |

### Lamp Folio (dark)

Warm reading-lamp paper rather than pure `#000000` black or cold blue-grey.

| Token | Hex | Role | Measured contrast vs page |
|---|---|---|---|
| `--bg-page` | `#171614` | Page paper | baseline |
| `--bg-surface` | `#201e1b` | Top bar, original post band, form surfaces | subtle lift |
| `--bg-well` | `#282521` | Inline quote-reply well and nested quote embeds | subtle recess |
| `--bg-well-hover` | `#312d28` | Hover tint for quiet rail buttons | interactive |
| `--ink-primary` | `#ece8e0` | Primary prose and headings | 14.80:1 (13.61:1 on surface) |
| `--ink-secondary` | `#b6b0a4` | Secondary copy, handles, timestamps, counts, quote ranks, status notes | 8.38:1 (7.71:1 on surface, 7.07:1 on well) |
| `--ink-muted` | `#918b7f` | Input placeholders and search icon | 5.34:1 |
| `--rule` | `#312d28` | Hairline post separators | structural |
| `--rule-strong` | `#453f38` | Section dividers and nested thread rails | structural |
| `--accent` | `#78b2f0` | Calm azure for links, focus rings, progress line | 8.12:1 (6.03:1 on accent-soft) |
| `--accent-soft` | `#203042` | Active filter tint and text selection background | highlight |
| `--reply-pine` | `#5fb89c` | Direct replies section rule, split bar, author badge | 7.60:1 |
| `--reply-pine-soft` | `#1c3029` | Root author reply badge tint | semantic |
| `--quote-sienna` | `#d99a59` | Quote posts section rule, split bar, reply well edge | 7.51:1 |
| `--quote-sienna-soft` | `#342719` | Quote accent tint | semantic |
| `--mark-bg` | `#5c471b` | Search match highlight (`<mark>` with `#f5efe2` ink) | highlight |
| `--error` | `#f0766d` | Error status copy and borders | status |

## Layout geometry

- **Desktop (1440x900):** sticky `52px` top bar with a `2px` scroll-linked reading progress line directly beneath it (`transform: scaleX()`). Centred `1028px` workspace consisting of a `248px` sticky left contents rail (independently scrollable), a `40px` column gap, and a `740px` reading column. Quote entries reserve a `36px` left rank gutter so all prose aligns cleanly.
- **Mobile (<= 920px, verified at 390x844):** single column with `16px` horizontal gutters. The URL header stays static at the top so vertical reading height is preserved; a compact sticky `44px` jump strip (`Original`, `Replies`, `Quotes`) with the `2px` reading progress line anchors navigation. Search, sort, and filter controls stay static in the reading flow. All interactive controls meet a `44x44px` minimum target size.
- **Nesting depth cap:** nested replies indent under a `1px` vertical rail (`18px` desktop, `14px` mobile) up to depth 4. Depths 5 to 8 stay flush with level 4 and include an explicit `Replying to @handle` context line.

## Surfaces, rules, and motion

- **Rules over cards:** posts sit directly on the page paper separated by `1px` hairlines with no rounded post cards, no drop shadows, no gradient washes, and no glass effects. Surface contrast is reserved for the original post anchor band (bounded by a `2px` ink top rule) and inline-expanded quote reply wells (marked by a `2px` sienna left rail).
- **Motion:** functional feedback only (`140ms ease-out` transitions on hover and focus; zero load choreography). `@media (prefers-reduced-motion: reduce)` disables smooth scroll and transitions.
- **Accessibility:** `2px solid var(--accent)` focus rings with `2px` offset, `aria-expanded` and explicit accessible names on every disclosure, `aria-live="polite"` regions for search counts and bulk loading progress, and styled `::selection`, `caret-color`, thin scrollbars, and `text-underline-offset`.
