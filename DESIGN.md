# Orbit — Design system and decisions

## Visual direction

Orbit is designed as a **modern celestial planisphere and observatory engraving plate**: concentric hairline orbits, compass graduations, a still centre, and real Bluesky posts acting as the celestial bodies. The orbit map is where all visual boldness lives; the top bar, ranked ledger, and post inspector remain quiet, precise, and subordinate to the conversation itself.

## Principles drawn from the design skills

### From `impeccable` (`SKILL.md` and `reference/craft-floor.md`)

- **Mode-appropriate ambition (Experience + Operate):** The map viewport commits fully to the planisphere instrument metaphor, while the ledger and inspector follow Operate/Read discipline—predictable scanability, restrained chrome, and measures under 68ch.
- **Browser surfaces as part of the craft floor:** Text selection (`::selection`), input caret (`caret-color`), thin custom scrollbars, `:focus-visible` outlines, `text-underline-offset`, and `tabular-nums lining-nums` numerals are all themed directly from the palette instead of shipping browser defaults.
- **Honest states:** Empty, loading, partial-failure, sampled, and unavailable-quote states are designed with specific plain-language copy rather than error styling or filler. Example 1's empty inner halo reads as a calm dashed reticle (`No direct replies`) rather than a missing component.
- **Zero-defect verification:** Verified visually across desktop light, desktop dark, inspector open, dense reply halo (Example 2), landing state, and mobile (`390×844`), plus mechanical audit via `impeccable detect` (zero findings).

### From `frontend-design` (`SKILL.md`)

- **Subject-grounded identity:** Rather than dropping a generic dashboard skin onto social data, every structural line encodes real meaning: inner dashed/solid halo = direct replies, outer ring index = engagement rank, miniature sub-orbits = quote reply trees.
- **Spend boldness in one place:** The concentric SVG orrery is the single memorable artefact. Everything around it recedes behind hairline borders and quiet mineral surfaces.
- **Intentional copy and active voice:** Sentence-case headings throughout, British English (`centre`, `visualised`, `colour`), concrete actions (`Map thread`, `Try the example`, `Open on Bluesky`), and zero marketing filler or exclamation marks.
- **One orchestrated motion moment:** On cold load, orbit rings draw into place (`orbit-draw`) and nodes settle with a short stagger (`orbit-settle`). Thereafter, motion only answers user actions (hover/focus dimming and highlighting). No ambient looping animation; `prefers-reduced-motion` disables transitions and draw animations cleanly.

### Avoiding named generic AI-design tells

Orbit explicitly avoids every default called out across both skills:

- **No warm cream + high-contrast serif + terracotta:** Daylight mode uses cool mineral porcelain (`#eef2f5`) with Prussian cobalt (`#1b5aa6`) and verdigris (`#17786e`), not `#f4f1ea` cream or `#d97757` terracotta.
- **No near-black + single neon accent:** Night mode is a deep Prussian observatory indigo (`#0d1520` / `#131e2d`) with balanced azure, aquamarine, and warm brass roles—no `#0b0b0b`/`#111`, no acid green, no neon glow or starfield noise.
- **No SaaS card grid, gradient washes, or glassmorphism:** Flat mineral plates separated by crisp 1px hairlines; soft offset shadows are reserved strictly for floating elements (centre post plate, tooltip, mobile sheet).
- **No template chrome:** Zero tracked-out all-caps eyebrows above headings, zero `A · B · C` middle-dot metadata strings, zero `WORD — fragment` headers, zero `→` appended to links (canonical external links use a consistent 1.4px-stroke inline SVG icon), and zero decorative monospace faces.
- **No overused default typefaces:** Uses `Bricolage Grotesque` for display headings and `Atkinson Hyperlegible Next` for body text and tabular instrument numerals, avoiding Fraunces, Space Grotesk, Inter-as-display, DM Sans, and Space Mono.

## Colour palettes

Both schemes are first-class and switch automatically via `prefers-color-scheme`, with a subtle manual cycle (`Automatic` / `Daylight chart` / `Observatory night`) in the top bar.

### Daylight chart (light mode)

| Role | Token | Hex | Usage |
|---|---|---|---|
| Mineral plate | `--bg-canvas` | `#eef2f5` | Orbit canvas, recessed inputs, legend footer |
| Chart surface | `--bg-surface` | `#f7f9fb` | Top bar, ranked ledger, post inspector |
| Elevated plate | `--bg-elevated` | `#ffffff` | Centre post card, focused input, active label pill |
| Subtle wash | `--bg-subtle` | `#e2e9ef` | Hovered ledger rows, score bar tracks, media chips |
| Prussian ink | `--ink-primary` | `#132030` | Primary headings, post body, handles (> 14:1 contrast) |
| Slate ink | `--ink-secondary` | `#43576d` | Secondary copy, counts, descriptions (> 6.5:1) |
| Engraved ink | `--ink-muted` | `#586c82` | Captions, timestamps, halo annotations (> 5.0:1) |
| Observatory cobalt | `--accent-primary` | `#1b5aa6` | Active orbit ring, primary CTA, links, focus ring |
| Verdigris reply | `--accent-reply` | `#17786e` | Inner reply halo, reply filaments, quote moons |
| Oxidised copper | `--accent-quote` | `#9e4b1e` | Quote node halo, ledger score bars, breakdown score |
| Engraved track (minor) | `--orbit-line` | `#8499ac` | Minor concentric quote orbit strokes (2.62:1 vs canvas) |
| Engraved track (major) | `--orbit-line-major` | `#72889e` | Innermost, every 5th, and outermost quote rings; reply tree rail (3.26:1 vs canvas) |
| Hairline rule | `--border-hairline` | `#d0dbe5` | Panel boundaries and ledger row dividers |
| Alert crimson | `--danger` | `#b3261e` | Inline URL validation and API error banners |

### Observatory night (dark mode)

| Role | Token | Hex | Usage |
|---|---|---|---|
| Nocturnal indigo | `--bg-canvas` | `#0d1520` | Orbit canvas, recessed inputs, legend footer |
| Deep slate surface | `--bg-surface` | `#131e2d` | Top bar, ranked ledger, post inspector |
| Elevated slate | `--bg-elevated` | `#182638` | Centre post card, active label pill |
| Subtle wash | `--bg-subtle` | `#1c2c41` | Hovered ledger rows, score bar tracks |
| Starlight silver | `--ink-primary` | `#e6eef7` | Primary text and handles (> 14:1 contrast) |
| Cool slate text | `--ink-secondary` | `#9fb3c9` | Secondary copy and excerpts (> 7.5:1) |
| Engraved mist | `--ink-muted` | `#7f97b2` | Captions, timestamps, rank indices (> 5.1:1) |
| Celestial azure | `--accent-primary` | `#63a4f5` | Active orbit ring, primary CTA, links, focus ring |
| Aquamarine reply | `--accent-reply` | `#49c2b4` | Inner reply halo, reply filaments, quote moons |
| Warm brass | `--accent-quote` | `#e09456` | Quote node halo, ledger score bars, breakdown score |
| Engraved track (minor) | `--orbit-line` | `#455d78` | Minor concentric quote orbit strokes (2.70:1 vs canvas) |
| Engraved track (major) | `--orbit-line-major` | `#506a87` | Innermost, every 5th, and outermost quote rings; reply tree rail (3.28:1 vs canvas) |
| Hairline rule | `--border-hairline` | `#223348` | Panel boundaries and ledger row dividers |
| Alert coral | `--danger` | `#f0756e` | Inline URL validation and API error banners |

## Typography

- **Display voice:** `Bricolage Grotesque` (weights 500, 600, 700, `font-display: swap`, system sans fallback). Used for the `Orbit` wordmark, landing headline (`1.55rem`, `-0.025em` tracking), panel headings (`1.05rem`), inspector display names, and engagement totals.
- **Body, UI, and instrument numerals:** `Atkinson Hyperlegible Next` (weights 400, 500, 600, 700, `font-display: swap`). Chosen for unambiguous letterforms and open, legible figures (`font-variant-numeric: tabular-nums lining-nums`), giving scores, counts, and orbit ranks instrument precision without resorting to decorative monospace.
- **Measure:** Post body in the inspector is capped at `68ch` (`65ch` for nested replies) with `1.56` line height for comfortable reading.

## Spacing and radius rules

- **Spatial rhythm:** Dense grouped metadata (`4px–8px`), clear panel padding (`15px–20px`), compact 58px top bar leaving maximum vertical area (`842px` at `1440×900`) to the orbit map.
- **Radii by hierarchy:** Controls, inputs, and status chips use `4px` (`--radius-sm`); tooltips, embed cards, and score breakdown panels use `8px` (`--radius-md`); only the centre post card and landing plate use `12px` (`--radius-lg`). No uniform SaaS card radius across unrelated elements.

## Layout and geometry principles

- **Desktop (`1440×900`):** Two-column workspace—fluid SVG orbit stage on the left (with a compact map-local key in the top-left corner and a south radial `quietest` → `loudest` tick scale), fixed `368px` right rail hosting the ascending quote posts ledger (with a "Most engaged" jump shortcut, explicit `Ring / Quote post / Score` column header, and a reserved 28px bottom scroll cue strip below the scroll container) and slide-over post inspector (cobalt-accented selection banner naming rank + handle, grammatical metric labels, 27px nested reply tree rails with elbows, and a reserved 28px bottom scroll cue strip outside the scrolling replies). Selecting a quote post highlights its full orbit ring in place without obscuring the map.
- **Mobile (`390×844`):** Rather than shrinking 15+ labelled rings and the central post card into unreadable microtype (~4.7px text and 7px tap targets), viewports ≤640px honestly render the orrery as a compact (`256px`), non-interactive visual overview (rings + quote dots + a crisp HTML/CSS screen-space centre marker with zero `<text>` or `<foreignObject>` inside the SVG) with an explanatory caption directly beneath it, hide zoom/fit chrome, and place a two-tile thread summary above the ledger (direct replies opening the centre-post inspector; quote posts count anchoring to the list). Every tappable control meets a `≥44×44px` hit target.
- **Refinement trade-offs:** To keep the planisphere hairline character while meeting ≥2.5:1 ring contrast, Orbit uses `vector-effect: non-scaling-stroke` with two muted slate tones (`--orbit-line` at 2.62:1 / 2.70:1 for minor rings; `--orbit-line-major` at 3.26:1 / 3.28:1 on ring 1, every 5th ring, and the outermost ring) rather than thicker strokes, shadows, or glows. The enlarged central card (`476×286` SVG units) keeps body text ≥12px and counts ≥11px effective at `1440×900` while staying framed inside the inner halo; below `640px`, the card is hidden and replaced with a screen-space 14px dot-and-ring centre marker while the summary tile provides full access to the original post.
- **Rank-based concentric radii:** Quote orbit radii step outward strictly by engagement rank so one viral quote cannot compress quieter quotes into an unreadable cluster.
- **Zero-overlap label placement:** Quote nodes start on a golden-angle spiral (`137.5°`), then a two-pass solver checks label bounding boxes against the centre card, all node circles, and previously placed labels—nudging nodes along their own constant-radius ring whenever clearance is tight.

## Motion rules

- **Cold load entrance:** Rings draw via `stroke-dashoffset` (`640ms`, `cubic-bezier(0.16, 1, 0.3, 1)`) staggered by `22ms` per ring (capped at `420ms`); nodes and labels settle over `360ms`. Cached loads skip the draw animation to feel instantaneous.
- **Interactive response:** Hovering or focusing a quote node or ledger row highlights its orbit ring, label pill, and moon cluster while dimming unrelated orbits (`160ms ease`) so the relationship between ring, quote, and sub-replies reads immediately.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` removes all stroke-draw animations, fade delays, and transitions.

## Why this is not a template

A template wraps social posts in uniform rounded cards, drops a generic radial chart library in a box, and decorates the header with all-caps kickers and gradient accents. Orbit starts from the shape of Bluesky discourse itself—a single post radiating into direct replies and increasingly resonant quote-post conversations—and builds a bespoke, framework-free SVG planisphere where every ring, tick, moon dot, and ledger row directly encodes conversation structure, with real Bluesky avatars and text as the primary visual material.
