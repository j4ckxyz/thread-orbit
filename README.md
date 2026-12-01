# Orbit

A fast, zero-build webapp that maps any Bluesky thread as concentric orbits: direct replies at the centre, quote posts ringed outward by engagement with their own replies orbiting as moons.

![Orbit desktop view showing the Atmosphere Groups thread with an intentionally calm empty inner halo, map-local key, quietest-to-loudest radial scale, quote posts ascending outward, and a non-overlapping bottom scroll indicator](screenshots/desktop.png)

## Run it

Orbit is a pure static site (`index.html`, `styles.css`, and native ES modules under `js/`) with no build step, bundler, or backend proxy. Serve the repository root with Python:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Or run `./scripts/serve.sh`, then open `http://127.0.0.1:4173`.

Shareable links work via `?url=`:

```text
http://127.0.0.1:4173/?url=https%3A%2F%2Fbsky.app%2Fprofile%2Fatmospheregroups.org%2Fpost%2F3n3my6azrwc2b
```

## Views

### Post inspector with nested reply tree

Clicking or pressing Enter on any orbit node, ledger row, reply dot, or the centre post opens the inspector with full post text, Bluesky facets, embedded media/link cards, a transparent engagement score breakdown, and the nested reply tree.

![Orbit post inspector open on @divy.zone showing engagement breakdown and nested reply tree alongside the highlighted cobalt orbit ring](screenshots/inspector.png)

### Mobile layout (390×844)

On narrow viewports (≤640px), the orbit map renders as a compact non-interactive visual overview with a screen-space centre marker (no microtype inside the SVG) and an explanatory caption, paired with a thread summary bar (direct replies opening the centre-post inspector and quote posts count jumping to the list) above the ranked ledger. Selecting any post opens a dismissible bottom-sheet inspector.

![Orbit mobile view at 390x844 showing compact non-interactive orbit overview with screen-space centre marker, thread summary bar, and ranked quote posts ledger](screenshots/mobile.png)

## How it works

### Bluesky public AppView API

All data is fetched directly in the browser from `https://public.api.bsky.app/xrpc` (which sends `access-control-allow-origin: *`, requiring no API key or server proxy):

1. `com.atproto.identity.resolveHandle?handle=<handle>` — resolves profile handles to DIDs (skipped for `did:...` actors and cached locally for 24 hours).
2. `app.bsky.feed.getPostThread?uri=<at-uri>&depth=10&parentHeight=0` — loads the centre post and its nested reply tree, firing in parallel with quote pagination so the centre renders immediately.
3. `app.bsky.feed.getQuotes?uri=<at-uri>&limit=100&cursor=<cursor>` — paginates up to 300 quote records.
4. `app.bsky.feed.getPostThread` (per quote with `replyCount > 0`) — streams each quote's own reply tree with a concurrency cap of 5 and a 10-second `AbortController` timeout, skipping redundant network calls for quotes with zero replies.

### Engagement ordering and limits

Every quote post is scored transparently:

```text
score = likes + 2 × reposts + 3 × replies + 2 × quotes
```

- Quotes sort **ascending** by score (innermost ring = lowest engagement, outermost ring = highest engagement). Ties break by earlier `indexedAt`.
- Orbit radii are **rank-based**, not linear in raw score, so one viral quote never compresses quieter rings together.
- Up to **300** quote records are fetched and at most **80** are visualised. When more than 80 exist, Orbit samples evenly across the sorted engagement range (always keeping the innermost and outermost quotes) and notes the sampling honestly in the ledger header.
- Deleted or blocked quote posts are skipped and counted in a quiet note (e.g. `1 quote unavailable (deleted or blocked).`).
- Reply trees cap depth at **8**, with at most **250** nodes in the centre halo and **120** nodes per quote cluster; any truncated branch links directly to `bsky.app` with an exact remaining count.
- HTTP `429` responses automatically retry once with backoff (`Retry-After` header or 1.2s); partial failures preserve everything already rendered and offer a Retry button.
- Normalised thread payloads are cached in `localStorage` under a versioned key (`orbit:v1:<at-uri>`) for 10 minutes (skipping payloads over ~1.45MB and failing silently on quota errors). Cached loads render immediately and revalidate quietly in the background.

## Measured performance

Measured in headless Google Chrome via `scripts/screenshot.cjs` using `performance.now()` around the live Bluesky data pipeline:

| Scenario | Centre rendered | Quotes mapped | Full load (incl. reply clusters) | Target |
|---|---|---|---|---|
| Example 1 (`atmospheregroups.org/3n3my6azrwc2b`, 0 direct replies, live quote posts) — cold | **513 ms** | **196 ms** | **1,338 ms** | < 3,000 ms |
| Example 1 — `localStorage` cache hit (background revalidation: 195 ms) | **64 ms** | **64 ms** | **64 ms** | < 300 ms |
| Example 2 (`bsky.app/3n25midjy722x`, 81 direct replies / 168 loaded nodes, 27 available quotes) — cold | **51 ms** | **107 ms** | **503 ms** | < 6,000 ms |

- Shipped static code (`styles.css` + `js/*.js`): `130.3 KB` uncompressed, `31.5 KB` gzipped, zero runtime dependencies.
- Preconnect hints to `https://public.api.bsky.app` and `https://cdn.bsky.app`; fonts loaded with `display=swap`.

## Tests and verification

Run the URL parser, engagement formula, sorting, sampling, and facet unit tests:

```bash
npm test
```

Run the Playwright verification and screenshot capture (requires `/usr/bin/google-chrome` and `npm install` for `playwright-core`, with the local server running on port 4173):

```bash
npm run screenshot
```

## Design and product notes

- [DESIGN.md](DESIGN.md) — named Daylight Chart and Observatory Night palettes, typography, layout geometry, motion rules, and how Orbit avoids generic template defaults.
- [PRODUCT.md](PRODUCT.md) — audience, core job, and success conditions.

## What I'd do next

- Add a ledger filter and sort toggle (e.g. filter to quotes with replies, or search by handle/text) without changing the concentric ring ordering.
- Support clicking any quote post inside the inspector to "re-centre" Orbit on that quote and explore its own outward quote rings.
- Offer a one-click PNG/SVG export of the current orbit plate (including legend and timestamp) for sharing threads directly back to Bluesky.
- Add optional mobile drill-down: tap a ring segment to open its quote in the bottom sheet, or switch the overview into a zoomable map while keeping the list as the primary reading surface.
