# Product specification: Threadline

## Audience and job

Threadline is a reading-first web reader for Bluesky threads. It is built for readers, journalists, and researchers who want to digest the full discussion around a Bluesky post, including direct replies, nested reply chains, quote posts, and the replies inside those quote posts, without clicking through modals or losing their place.

## Core principles

1. **Read in full by default:** original posts, direct replies, nested replies, and quote posts render without text clamping or single-line excerpt truncation.
2. **Inline expansion, no reading modals:** quote posts with replies expand directly beneath the quote inside a tinted well with a visible vertical thread rail, parent disclosure, and bottom collapse control.
3. **Fast first paint, lazy depth:** initial load fetches only the root thread and quote posts in parallel. Quote reply threads load on demand per quote, or all at once via the opt-in "Load all quote replies" action (concurrency 4, progress indicator, and Cancel control).
4. **Honest digest aids:** a text-first discussion summary beneath the original post reports factual counts (direct replies, nested replies, quote posts, replies inside quote threads, unique authors in loaded posts), a 6px labelled split bar showing direct versus quote balance, and jump links to the most engaged and most replied quotes. No KPI card grids, no AI summaries, no inferred sentiment.
5. **Direct search, sort, and filter:** live case-insensitive search across text, display names, and handles with `<mark>` highlights, auto-expanded matching branches, and exact counts. Sorting covers Most engaged, Most replied, Oldest, and Newest; filtering covers All, With replies, and Without replies. Non-default state syncs to `?url=&q=&sort=&filter=` via `history.replaceState`.
6. **Zero backend, zero build:** static HTML, CSS, and native ES modules calling `https://public.api.bsky.app/xrpc` directly from the browser.

## Success criteria

- Cold load renders root post under 500ms to 900ms and full thread under 1,000ms (small quote-led thread) or 1,500ms (large reply-heavy thread); `localStorage` cache hits render under 200ms.
- Zero quote-reply network requests run on initial page load.
- Expanding a quote with replies fetches once, caches in memory and `localStorage`, and re-expanding makes zero network requests.
- "Load all quote replies" streams every quote thread with replies inline, shows progress and a Cancel control, and includes loaded quote replies in search.
- First paint renders root post, up to 20 top-level direct replies (children expanded to depth 2, max 3 per branch), and up to 25 quote posts, with one-click "Show all" controls so nothing is permanently hidden.
- Full keyboard navigation (`j`, `k`, `Enter`, `o`, `/`, `c`, `e`, `Esc`, `?`), visible focus rings, `aria-expanded` on all disclosures, `aria-live` status updates, and `prefers-reduced-motion` support.
- Single-column mobile layout at 390x844 with zero horizontal overflow, sticky 44px section jump strip, minimum 44x44px interactive controls, and depth-capped nesting with explicit reply context.
