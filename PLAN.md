# Threadline: plan for a reading-first replacement for Orbit

Threadline replaces Orbit's radial map with a calm, structured thread reader in the same repository (`j4ckxyz/thread-orbit`, with Orbit preserved at tag `orbit-v1`). Every direct reply, nested sub-thread, quote post, and quote reply becomes directly readable in one continuous document.

## 1. Diagnosis

Orbit makes reading a Bluesky thread harder than it needs to be:

- **Radial scanning fights reading:** concentric rings force eye jumps across whitespace and angles instead of steady vertical scanning down a consistent measure.
- **Click-to-read indirection:** the centre post clamps at three lines, direct replies shrink to unlabelled dots, and every quote requires clicking into a 368px slide-over inspector or mobile sheet. Reading 27 quotes means 27 open/close cycles.
- **Hidden quote replies:** sub-threads on quote posts appear only as tiny moon dots; comparing or reading them inline is impossible.
- **Label truncation:** handles and post excerpts clip to a single line in both the SVG labels and the side ledger, hiding the substance of a quote before click.
- **Backwards reading order:** sorting quotes ascending puts zero-engagement posts nearest the centre and pushes the main discussion to the rim, while direct replies sit in an unordered halo.
- **No search or filtering:** finding a specific handle, phrase, or only quotes that sparked replies is impossible.
- **Map as hero over content:** at 1440x900 the diagram takes ~74% of the viewport while text is squeezed into a 368px rail; at 390x844 it becomes a 256px non-interactive ornament above a list.

**Reuse from Orbit:**
- `js/api.js`: `fetchJson` (10s `AbortController` timeout, HTTP 429 retry-after backoff), `resolveAtUri` + 24h handle-to-DID cache, `fetchPostThread`, `fetchAllQuotes` (pagination up to 300), `normalisePostView`, `normaliseReplyTree`, `localStorage` thread cache (10m TTL, 1.45MB cap), and `ApiError`. Refactor to remove eager quote-reply fetching (`runPool`), remove the 80-quote sampling cap, add a per-URI lazy quote-reply loader, and move cache keys to `threadline:v1:`.
- `js/parser.js`: `parseBlueskyPostInput`, `buildCanonicalBskyUrl`, `computeEngagementScore`, `parseFacetSegments` (UTF-8 byte offsets), `formatCount`, `pluralise`, `formatCountWithUnit`, `formatTimestamp`, and example URL constants. Drop `sampleEvenly` and `MAX_VISUALISED_QUOTES`; add sort comparators and search matching.
- `js/render-ui.js`: `renderRichText`, `renderEmbed` (images, external links, video thumbnails, quoted records with `skipQuotedUri` deduplication), `externalLink` SVG icon, and nested reply-list helpers.
- `test/parser.test.mjs` and `scripts/serve.sh`: keep the zero-dependency Node test runner and local server; rewrite `scripts/screenshot.cjs` for Threadline checks.

**Discard from Orbit:**
- `js/layout.js` (golden-angle spiral, ring radii, label collision solver, handle truncation) and `js/render-map.js` (SVG orrery, pan/zoom, centre `<foreignObject>`, tooltips).
- Orbit's map+rail shell, slide-over inspector, mobile bottom sheet, and orbit/halo/moon copy across `index.html`, `styles.css`, `js/app.js`, `DESIGN.md`, and `PRODUCT.md`.

## 2. The job

**Reader and posture:** a Bluesky reader, journalist, or researcher opening a thread on desktop or phone to understand the full conversation around a post, especially where discussion split into quote posts. They alternate between skimming the shape of the thread and reading specific sub-threads deeply.

**What "done" means:** paste a Bluesky URL or open a `?url=` link, immediately see the original post in full and the shape of the discussion, read every direct reply and nested thread in sequence, read every quote post in full without modals, expand any quote's own replies inline without losing scroll position, search or filter to locate specific voices, and jump to `bsky.app` for any item. Nothing important sits behind a decorative interaction.

## 3. Information architecture and layout

Two columns on desktop (1440x900), one column on mobile (390x844). No third column: a right-hand detail drawer would recreate Orbit's click-to-read split.

- **Desktop 1440x900:** sticky `52px` top bar, then a centred `1028px` workspace (`248px` sticky left outline rail + `40px` gap + `740px` reading column). Post body measure caps at `66ch` (`~620px`), with a `36px` left rank gutter inside the `740px` column for quote indices.
- **Mobile 390x844:** single full-width column (`16px` horizontal padding, `358px` content width), `44px` minimum tap targets, and a compact sticky jump strip (`Original`, `Replies`, `Quotes`) below the top bar replacing the left rail.

```text
Desktop 1440x900
+----------------------------------------------------------------------------------+
| Threadline   [ https://bsky.app/profile/.../post/...        ] [Load]  [Theme][?] | 52px
+----------------------------------------------------------------------------------+
|  Outline (248px, sticky)  |  Reading column (740px max, 66ch text measure)       |
|                           |                                                      |
|  | Original post          |  @bsky.app  24 Nov 2026               Open on Bluesky|
|    Discussion summary     |  Full root post text in Literata serif, never        |
|    Direct replies (81)    |  clamped. Links, mentions, and embeds inline.        |
|    Quote posts (27)       |  4,812 likes   619 reposts   81 replies   27 quotes  |
|                           |  --------------------------------------------------  |
|  Notable quotes           |  Discussion summary                                  |
|    @divy.zone (14 rep)    |  81 direct replies (168 nested) | 27 quotes (31 rep) |
|    @danabra.mov (9 rep)   |  [============= pine =============|==== sienna ====] |
|                           |  Most engaged: @divy.zone   Most replied: @danabra.. |
|                           |  --------------------------------------------------  |
|                           |  [Search text or @handle] [Sort v] [All|With|No rep] |
|                           |                                                      |
|                           |  Direct replies  81 (168 nested)     [Collapse all]  |
|                           |  @alice.bsky.social  14:02                           |
|                           |  Full reply body text...                             |
|                           |  |-- @bob.dev  14:05                                 |
|                           |  |   Nested reply body text...                       |
|                           |  |   [Show 3 more replies]                           |
|                           |  [Show all 81 direct replies]                        |
|                           |  --------------------------------------------------  |
|                           |  Quote posts  27                                     |
|                           |  1   @divy.zone  14:11                Score 148      |
|                           |      Full quote post text, never truncated...        |
|                           |      [Hide 14 replies]                               |
|                           |      +--------------------------------------------+  |
|                           |      | @carol.io  14:15                           |  |
|                           |      | Inline quote reply with 1px thread rail... |  |
|                           |      | [Hide replies]                             |  |
|                           |      +--------------------------------------------+  |
|                           |  2   @danabra.mov  14:20              Score 112      |
|                           |      Full quote post text...  [Read 9 replies]       |
+----------------------------------------------------------------------------------+

Mobile 390x844
+---------------------------------------+
| Threadline                 [Theme][?] |
| [ Paste Bluesky URL...      ] [Load]  |
+---------------------------------------+
| Original | Replies (81) | Quotes (27) | sticky jump bar (44px)
+---------------------------------------+
| @bsky.app  24 Nov 2026                |
| Full root post text and embeds...     |
| 4,812 likes  619 reposts  81 replies  |
| ------------------------------------- |
| Discussion summary                    |
| 81 direct (168 nested), 27 quotes     |
| [======== pine ========|=== sienna ==]|
| Most engaged: @divy.zone              |
| ------------------------------------- |
| [Search posts or @handles           ] |
| [Sort: Most engaged v] [All|With|No ] |
| ------------------------------------- |
| Direct replies (81)                   |
| @alice.bsky.social  14:02             |
| Full reply text...                    |
| |- @bob.dev  14:05                    |
| |  Nested reply (indent capped at 4)  |
| [Show all 81 direct replies]          |
| ------------------------------------- |
| Quote posts (27)                      |
| #1 @divy.zone  14:11       Score 148  |
| Full quote text...                    |
| [Read 14 replies]                     |
+---------------------------------------+
```

## 4. Reading model

- **Original post:** always rendered in full at the top with rich-text facets, media or link embeds, timestamp, engagement counts, and canonical Bluesky link.
- **Direct replies ordering:** default **Most engaged** (descending `likes + 2*reposts + 3*replies + 2*quotes`, tie-breaking by earlier `indexedAt`) so substantive responses appear first, with one exception: direct self-replies by the root author pin to the top in chronological order so multi-post author threads read unbroken.
- **Nesting and folding:** replies nest under a `1px` vertical rail (`20px` indent desktop, `14px` mobile). Visual indentation caps at depth 4; depths 5 to 8 stay flush with level 4 and carry an explicit `Replying to @handle` line so mobile text never crushes into a narrow strip. Every reply with children has a single toggle (`Hide N replies` / `Show N replies`).
- **Handling 81 direct / 168 nested replies at first paint:** render the first **20** top-level direct replies immediately, with nested replies expanded to depth 2 (up to 3 children per branch; remaining children fold behind `Show N more replies`). Below item 20 sits a single `Show all 81 direct replies` button so the reader avoids multi-page clicking. If there are 0 direct replies, show one calm line (`No direct replies. Discussion took place in quote posts below.`).
- **Quote posts ordering and display:** default **Most engaged** (descending score, tie-breaking by earlier `indexedAt`), reversing Orbit's awkward ascending order. Every quote renders in full with its embeds (omitting the redundant quoted root post via `skipQuotedUri`). First paint renders up to **25** quotes; if more exist (up to 300 fetched, no 80-item sampling), a single `Show all N quote posts` button appends the rest.
- **Inline quote replies:** quotes with `replyCount > 0` display `Read N replies`. Clicking fetches that quote's reply tree lazily, caches it per URI, and opens a subtly tinted inline sub-thread directly underneath the quote with both top and bottom `Hide replies` controls. Quotes with 0 replies show no expand control.
- **Keeping your place:** no modals or route changes on expand. Browser scroll anchoring (`overflow-anchor: auto`) keeps surrounding content steady; clicking a bottom `Hide replies` button scrolls the parent quote header gently back into view if it had scrolled off screen.

## 5. Digest aids

Placed directly beneath the root post as a quiet, text-first summary band (no dashboard KPI cards, no AI summaries, no inferred sentiment):

- **Factual counts:** direct replies (plus loaded nested count), quote posts (noting unavailable or capped quotes honestly), total replies inside quote posts (summed from `replyCount` on `getQuotes` with zero extra requests), and unique participants across loaded replies and quotes.
- **One quiet visual encoding:** a `6px` full-width split bar in reply pine and quote sienna showing the balance between direct-reply discussion and quote-post discussion. It communicates Orbit's single useful insight (where the conversation moved) in six pixels instead of three quarters of the screen.
- **Jump anchors:** inline links to **Most engaged quote** (`@handle`, score) and **Most replied quote** (`@handle`, N replies), plus the same top 2 to 3 quotes echoed in the desktop outline rail.

## 6. Search, sort and filter

A single compact discussion toolbar sits above the Direct replies section (sticky beneath the `52px` top bar on desktop; static on mobile to protect reading height):

- **Search:** live case-insensitive substring match over post text, author display name, and `@handle` across loaded direct replies, nested replies, quote posts, and any expanded quote replies. Matching branches auto-expand, hits highlight with `<mark>`, and an inline status line reports exact counts (`4 replies, 3 quotes`).
- **Sort:** `Most engaged` (default), `Most replied`, `Oldest`, `Newest`. Defaulting to `Most engaged` minimises reading effort on large threads; `Oldest` supports chronological reading when needed.
- **Filter:** three-state segmented control: `All` (default), `With replies` (`replyCount > 0`), `Without replies` (`replyCount === 0`). Defaulting to `All` guarantees nothing is hidden on arrival.
- **URL and persistence:** non-default state syncs via `history.replaceState` to `?url=...&q=...&sort=...&filter=...` so filtered views are shareable while clean `?url=` links from Orbit continue to work unchanged. `localStorage` stores only theme preference (`threadline:theme`) and API caches, not transient search state.

## 7. Keyboard and focus

All shortcuts ignore keypresses while an input is focused (except `Esc`):

- `j` / `k`: move DOM focus (`tabindex="-1"`) to the next or previous visible top-level item (root post, direct replies, quote posts) and scroll it cleanly into view (`block: 'nearest'`).
- `Enter`: toggle replies on the focused item (triggering lazy load on an unexpanded quote).
- `o`: open the focused post's canonical `bsky.app` URL in a new tab.
- `/`: focus the search input and select its contents.
- `c` / `e`: collapse all loaded nested reply branches / expand all already-loaded direct-reply branches (never triggering bulk network requests for unloaded quotes).
- `Esc`: clear search when focused inside it, close the `?` shortcut popover, or clear the active item highlight.
- `?`: toggle a compact keyboard-shortcuts popover.

**Coexistence and accessibility:** outline links move focus to target section headings (`tabindex="-1"`). Every disclosure carries `aria-expanded` and a specific accessible name (`Read 14 replies to @divy.zone`). Search counts and lazy-load completions announce via `aria-live="polite"`. Focus rings use `2px solid var(--accent)` with `2px` offset; `@media (prefers-reduced-motion: reduce)` disables smooth scroll and transitions.

## 8. Performance

- **Initial network pipeline:** after handle resolution (skipped for DIDs or 24h cache hits), fire only `getPostThread` for the root post and `getQuotes` (up to 3 pages of 100) in parallel. Zero quote-reply requests run on load. Root and direct replies paint as soon as `getPostThread` resolves.
- **Lazy expansion and caching:** clicking `Read N replies` on a quote calls `getPostThread(quoteUri)` once, deduplicates in-flight requests, and caches the normalised tree in memory and `localStorage` under `threadline:v1:q:<at-uri>` (10m TTL). Root + quotes cache under `threadline:v1:t:<at-uri>` (10m TTL, instant render with background revalidation, 1.45MB guard).
- **Target timings:**
  - Example 1 (0 direct replies, ~14 quotes): root rendered `< 500 ms`, full page ready `< 1,000 ms` cold, `< 150 ms` cache hit.
  - Example 2 (81 direct replies / 168 nested, 27 quotes): root + first 20 replies `< 700 ms`, full page ready `< 1,500 ms` cold, `< 200 ms` cache hit.
  - Lazy quote reply expansion: `< 450 ms` cold, `< 30 ms` cached.
- **Caps and deferrals:** maximum 300 quotes fetched, 300 root reply nodes (depth 8), 120 nodes per expanded quote (depth 8), linking any remainder to `bsky.app`. Defer quote reply fetches, image loading (`loading="lazy"`), and DOM creation beyond the initial 20 replies / 25 quotes. Keep total static assets under `25 KB` gzipped with zero build step.

## 9. Design direction

A quiet editorial dossier (Read + Operate mode), not a social feed clone or dashboard:

- **Typography:** **Literata** (variable optical size, 400/500/600, italic) for post prose (`17px/1.6` root post, `15.5px/1.56` replies and quotes, max `66ch` measure) paired with **IBM Plex Sans** (400/500/600, `tabular-nums lining-nums`) for the wordmark, headings, outline, handles, timestamps, counts, and controls. Avoid Inter, decorative monospace, and all-caps eyebrows.
- **Palettes (auto via `prefers-color-scheme` plus manual toggle):**
  - *Archival paper (light):* `#f8f9fa` page, `#ffffff` elevated bands, `#f0f2f5` subtle wells, `#161b22` primary ink (>15:1), `#48525e` secondary ink (>7:1), `#636e7b` muted ink (>4.8:1), `#dde2e8` hairlines, `#1d5fa7` cobalt accent, `#1f6f5b` reply pine, `#8c5220` quote sienna, `#b42318` error.
  - *Evening folio (dark):* `#14171c` page, `#1b1f26` surface, `#232832` subtle wells, `#e6eaf0` primary ink (>14:1), `#a5aeb9` secondary ink (>7.5:1), `#828d9b` muted ink (>4.8:1), `#2a303b` hairlines, `#73b0f4` azure accent, `#57b89c` reply pine, `#d99a5b` quote ochre, `#f2746c` error.
- **Rules over cards:** separate posts with `1px` hairlines on the reading surface rather than boxed rounded cards or drop shadows. Reserve surface contrast for the root post band and inline-expanded quote reply wells. Style `::selection`, `caret-color`, thin scrollbars, and `text-underline-offset` from the palette.
- **Rank gutters and section markers:** quote posts carry a quiet tabular rank (`1`, `2`, `3`) in the `36px` left gutter on desktop (inline on mobile) so post prose aligns cleanly. Section headings use sentence case with an inline tabular count and a short `2px` colour rule (pine for replies, sienna for quotes), no section numbering and no middle-dot metadata chains.
- **Motion and posture:** functional transitions only (`140ms ease-out` disclosure and focus response; zero load choreography). Restraint, a genuine screen-reading serif at `66ch`, generous margins at 1440x900, and uncramped full-width reading at 390x844 make the interface feel authored and calm without preciousness.

## 10. Risks and non-goals

**Design risks to guard against:**
- Slipping into a SaaS dashboard via boxed KPI stat cards or uniform rounded post cards.
- Letting sticky headers plus sticky toolbars consume vertical reading space on 390x844 screens.
- Over-indenting deep nested threads on mobile or crowding metadata lines with middle-dot strings.

**Deliberate non-goals:**
- No radial map, graph view, or spatial canvas.
- No AI summaries, sentiment tags, or topic clustering.
- No infinite feed, account timeline, or Bluesky login / write actions (like, repost, reply).
- No server proxy, bundler, or runtime framework.

## 11. Success tests

Verify against both live example posts in headless Chrome (light + dark, 1440x900 + 390x844) plus `npm test`:

1. **Example 1 (`atmospheregroups.org/post/3n3my6azrwc2b`):** root renders in full; empty direct-replies state is honest; summary shows 0 direct replies, exact quote count, and total replies inside quotes; all quotes render in full; expanding any quote with replies fetches once, renders inline, and re-expanding makes 0 network calls; cold load `< 1,000 ms`, cached `< 150 ms`.
2. **Example 2 (`bsky.app/post/3n25midjy722x`):** first paint renders root + 20 direct replies + 25 quotes; `Show all` makes all 81 direct replies and all loaded nested replies reachable, plus all 27 quotes; every quote with replies expands inline without losing scroll position; cold load `< 1,500 ms`, cached `< 200 ms`.
3. **Search, sort, filter, and URL state:** searching by handle and text filters both sections, highlights matches, and updates `?q=`; reloading restores query, sort, and filter cleanly.
4. **Keyboard and accessibility:** `j`/`k`, `Enter`, `o`, `/`, `c`, `e`, `Esc`, and `?` work without focus traps; every toggle exposes `aria-expanded` and a clear name.
5. **Responsive and hygiene:** zero horizontal overflow (`scrollWidth <= innerWidth`) at 390x844 and 1440x900; tap targets `>= 44x44px` on mobile; nested replies at depth 5+ remain readable at 390px; zero console errors, zero page errors, and all `npm test` unit checks pass.
