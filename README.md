# Threadline

A reading-first Bluesky thread reader with zero build step, zero framework, and zero backend. Paste any public Bluesky post URL or `at://` URI to read the original post, direct replies, nested conversations, quote posts, and inline quote replies in one calm document.

> Historical note: Threadline replaces the earlier Orbit radial visualisation on `main`. Orbit is preserved at git tag `orbit-v1`.

![Threadline desktop reading dossier at 1440x900 showing the Bluesky moderation inbox thread with sticky contents rail, full serif root post, discussion summary split bar, search and filter toolbar, and direct replies](screenshots/desktop.png)

## Run it

Threadline is a pure static site (`index.html`, `styles.css`, and native ES modules under `js/`). Serve the repository root locally with Python:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Or run `./scripts/serve.sh`, then open `http://127.0.0.1:4173`.

Shareable links work via `?url=` (with optional `&q=`, `&sort=`, and `&filter=` parameters when non-default):

```text
http://127.0.0.1:4173/?url=https%3A%2F%2Fbsky.app%2Fprofile%2Fatmospheregroups.org%2Fpost%2F3n3my6azrwc2b
```

## Views and features

### Inline quote replies and bulk loading

Quote posts render in full without clamping. Quotes with replies show a `Read N replies` control that fetches that quote's reply thread lazily, caches it per URI in memory and `localStorage`, and renders the nested conversation inline in a tinted well with both top and bottom `Hide replies` controls. To read every quote discussion at once, use the opt-in **Load all replies** button in the Quote posts header (concurrency 4, live progress counter, and a Cancel control).

![Threadline showing @divy.zone quote post expanded inline with its nested reply thread inside a tinted well and sienna rail, without modals or scroll jump](screenshots/quote-replies.png)

### Live search, sort, and filter

Search matches case-insensitively across post text, display names, and `@handles` across direct replies, nested chains, quote posts, and loaded quote replies, highlighting hits with `<mark>`, auto-expanding matching branches, and reporting exact counts. Sort by **Most engaged** (default), **Most replied**, **Oldest**, or **Newest**, and filter by **All**, **With replies**, or **Without replies**.

![Threadline search and filter state showing sticky search toolbar with Looking query, With replies filter, exact result counts, and highlighted matches inside loaded quote replies](screenshots/search.png)

### Mobile layout (390x844)

On narrow viewports (`<= 920px`), Threadline switches to a single column with `16px` gutters, a static URL bar so vertical space is preserved, a sticky `44px` jump strip (`Original`, `Replies`, `Quotes`) with the `2px` reading progress line, minimum `44x44px` tap targets, and nesting capped visually at depth 4 with explicit `Replying to @handle` lines for deeper replies.

![Threadline mobile layout at 390x844 showing single-column reading flow, sticky section jump strip, full root post, and labelled direct-versus-quote summary bar](screenshots/mobile.png)

## Keyboard shortcuts

Shortcuts are ignored while typing in an input (except `Esc`):

- `j` / `k`: move focus to the next or previous visible top-level post
- `Enter`: toggle replies on the focused post (lazy-loading a quote if needed)
- `o`: open the focused post on `bsky.app` in a new tab
- `/`: focus search
- `c` / `e`: collapse or expand loaded direct-reply branches
- `Esc`: clear search, close the shortcuts popover, or clear active item focus
- `?`: toggle the keyboard shortcuts popover

## How it works

### Bluesky public API pipeline

All data loads directly in the browser from `https://public.api.bsky.app/xrpc` (no API key or server proxy):

1. `com.atproto.identity.resolveHandle?handle=<handle>`: resolves profile handles to DIDs (skipped for `did:` actors and 24-hour `localStorage` cache hits).
2. `app.bsky.feed.getPostThread?uri=<at-uri>&depth=10&parentHeight=0`: loads the original post and up to 300 nested reply nodes (depth 8), firing in parallel with quote pagination so the root post and direct replies paint immediately.
3. `app.bsky.feed.getQuotes?uri=<at-uri>&limit=100&cursor=<cursor>`: paginates up to 300 quote posts with zero quote-reply requests on initial load.
4. `app.bsky.feed.getPostThread` (lazy per quote URI): triggered only when expanding a quote or clicking **Load all replies** (concurrency 4), deduplicating in-flight requests and caching per URI in memory and `localStorage` (`threadline:v1:q:<at-uri>`, 10-minute TTL).

### Engagement scoring and limits

Every post is scored transparently:

```text
score = likes + 2 * reposts + 3 * replies + 2 * quotes
```

- Direct replies default to **Most engaged** with direct self-replies by the root author pinned at the top in chronological order.
- Quote posts default to **Most engaged** descending (tie-breaking by earlier `indexedAt`), with no 80-item sampling cap (up to 300 fetched).
- First paint renders the root post, the first 20 top-level direct replies (children expanded to depth 2, max 3 per branch), and the first 25 quote posts; "Show all" controls reveal the remainder in one click.
- HTTP `429` responses retry once using `Retry-After` or a 1.2s backoff; every fetch has a 10-second `AbortController` timeout.
- Thread payloads cache in `localStorage` under `threadline:v1:t:<at-uri>` for 10 minutes (skipping payloads over 1.45MB) with instant cached render and silent background revalidation.

## Measured performance

Measured in headless Google Chrome via `npm run screenshot` (`scripts/screenshot.cjs`) against live Bluesky threads:

| Scenario | Root rendered | Quotes ready | Total load | Target |
|---|---|---|---|---|
| Example 1 (`atmospheregroups.org/3n3my6azrwc2b`, 1 direct reply, 21 quotes) cold | 446 ms | 570 ms | 584 ms | < 1,000 ms |
| Example 1 `localStorage` cache hit (background revalidation: 89 ms) | 1 ms | 1 ms | 1 ms | < 200 ms |
| Example 2 (`bsky.app/3n25midjy722x`, 81 reported / 76 loaded direct replies + 92 nested, 27 available quotes) cold | 495 ms | 456 ms | 510 ms | < 1,500 ms |

- Shipped static code (`styles.css` + `js/*.js`): `128.2 KB` uncompressed, `29.4 KB` gzipped (budget `< 40 KB`), zero runtime dependencies.
- Initial load makes exactly 1 `getPostThread` request (zero quote-reply fetches until requested).
- Expanding `@divy.zone` makes 1 network request with 0px scroll delta; collapsing and re-expanding makes 0 network requests.
- Mobile 390x844: 0px horizontal overflow (`scrollWidth = 390`), 86 interactive controls checked with 0 below 44x44px, 47 deep replies (depth 4+) at minimum width 301px.

## Tests and verification

Run the Node unit test suite (URL parsing, engagement score, sorting, filtering, search matching, URL state, thread summary, facets, pluralisation):

```bash
npm test
```

Run the Playwright live verification and screenshot capture (requires `/usr/bin/google-chrome`, `npm install` for `playwright-core`, and the local server on port 4173):

```bash
npm run screenshot
```

## Design and product notes

- [DESIGN.md](DESIGN.md): Stone Linen (light) and Lamp Folio (dark) palettes with measured contrast ratios, typography, layout geometry, and motion rules.
- [PRODUCT.md](PRODUCT.md): audience, core job, reading model, and success criteria.
