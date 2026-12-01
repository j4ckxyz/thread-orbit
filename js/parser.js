export const MAX_VISUALISED_QUOTES = 80;
export const MAX_FETCHED_QUOTES = 300;
export const HERO_EXAMPLE_URL =
  'https://bsky.app/profile/atmospheregroups.org/post/3n3my6azrwc2b';
export const REPLIES_EXAMPLE_URL =
  'https://bsky.app/profile/bsky.app/post/3n25midjy722x';

const DID_RE = /^did:[a-z]+:[a-zA-Z0-9._:%-]+$/;
const HANDLE_RE =
  /^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const RKEY_RE = /^[a-zA-Z0-9._~:-]{1,64}$/;

export function parseBlueskyPostInput(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return { ok: false, error: 'Paste a Bluesky post URL or an at:// post URI to begin.' };
  }
  const trimmed = rawInput.trim();

  if (trimmed.startsWith('at://')) {
    const parts = trimmed.slice(5).split(/[?#]/)[0].replace(/\/+$/, '').split('/');
    if (parts.length !== 3 || parts[1] !== 'app.bsky.feed.post') {
      return { ok: false, error: 'Invalid at:// URI. Expected at://did:.../app.bsky.feed.post/<rkey>.' };
    }
    const [actor, , rkey] = parts;
    const isDid = DID_RE.test(actor);
    if (!isDid && !HANDLE_RE.test(actor)) {
      return { ok: false, error: 'The actor in that at:// URI is not a valid DID or handle.' };
    }
    if (!RKEY_RE.test(rkey)) {
      return { ok: false, error: 'The post identifier (rkey) in that at:// URI is not valid.' };
    }
    return { ok: true, actor, isDid, rkey, atUri: isDid ? `at://${actor}/app.bsky.feed.post/${rkey}` : null };
  }

  let url;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : /^(?:www\.)?bsky\.app\//i.test(trimmed)
        ? `https://${trimmed}`
        : null;
    if (!withScheme) {
      return { ok: false, error: 'Enter a bsky.app post URL (https://bsky.app/profile/.../post/...) or an at:// URI.' };
    }
    url = new URL(withScheme);
  } catch {
    return { ok: false, error: 'That does not look like a valid URL. Paste a bsky.app post link or an at:// URI.' };
  }

  const host = url.hostname.toLowerCase();
  if (host !== 'bsky.app' && host !== 'www.bsky.app') {
    return { ok: false, error: 'Only bsky.app post links and at:// post URIs are supported.' };
  }

  const segs = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
  if (segs.length !== 4 || segs[0] !== 'profile' || segs[2] !== 'post') {
    return { ok: false, error: 'Expected a post URL shaped like bsky.app/profile/<handle>/post/<rkey>.' };
  }

  const actor = decodeURIComponent(segs[1]);
  const rkey = decodeURIComponent(segs[3]);
  const isDid = DID_RE.test(actor);
  if (!isDid && !HANDLE_RE.test(actor)) {
    return { ok: false, error: 'The profile handle or DID in that link is not valid.' };
  }
  if (!RKEY_RE.test(rkey)) {
    return { ok: false, error: 'The post ID in that link is not valid.' };
  }
  return { ok: true, actor, isDid, rkey, atUri: isDid ? `at://${actor}/app.bsky.feed.post/${rkey}` : null };
}

export function buildCanonicalBskyUrl(atUri, handle) {
  if (!atUri || typeof atUri !== 'string') return 'https://bsky.app';
  const [did, , rkey] = atUri.replace(/^at:\/\//, '').split('/');
  const actor = handle || did;
  return actor && rkey
    ? `https://bsky.app/profile/${encodeURIComponent(actor)}/post/${encodeURIComponent(rkey)}`
    : 'https://bsky.app';
}

export function computeEngagementScore(c) {
  const n = (v) => Math.max(0, Number(v) || 0);
  return (
    n(c?.likes ?? c?.likeCount) +
    2 * n(c?.reposts ?? c?.repostCount) +
    3 * n(c?.replies ?? c?.replyCount) +
    2 * n(c?.quotes ?? c?.quoteCount)
  );
}

export function sortQuotesAscending(quotes) {
  return [...quotes].sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    const tA = a.indexedAt ? Date.parse(a.indexedAt) : 0;
    const tB = b.indexedAt ? Date.parse(b.indexedAt) : 0;
    return tA !== tB ? tA - tB : String(a.uri || '').localeCompare(String(b.uri || ''));
  });
}

export function sampleEvenly(sortedItems, maxCount = MAX_VISUALISED_QUOTES) {
  if (sortedItems.length <= maxCount) return { items: sortedItems, sampled: false };
  const last = sortedItems.length - 1;
  const items = Array.from({ length: maxCount }, (_, i) => sortedItems[Math.round((i * last) / (maxCount - 1))]);
  return { items, sampled: true };
}

const numFmt = new Intl.NumberFormat('en-GB');
const dateFmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatCount(n) {
  return numFmt.format(Number(n) || 0);
}

export function pluralise(count, singular, plural = `${singular}s`) {
  return Number(count) === 1 ? singular : plural;
}

export function formatCountWithUnit(count, singular, plural = `${singular}s`) {
  const n = Math.max(0, Number(count) || 0);
  return `${formatCount(n)} ${pluralise(n, singular, plural)}`;
}

export function formatRepliesHeading(directReported, loadedTotal = 0, loadedDirect = 0) {
  const direct = Math.max(0, Number(directReported) || 0, Number(loadedDirect) || 0);
  const total = Math.max(0, Number(loadedTotal) || 0);
  const directBase = Math.max(0, Number(loadedDirect) || 0);
  const nested = Math.max(0, total - directBase);
  if (direct === 0 && total === 0) return 'Replies';
  if (nested > 0) return `Replies (${formatCount(direct)} direct, ${formatCount(nested)} nested)`;
  return `Replies (${formatCount(direct)} direct)`;
}

export function formatTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}

export function parseFacetSegments(text, facets) {
  if (!text) return [];
  if (!Array.isArray(facets) || !facets.length) return [{ type: 'text', text }];
  const bytes = new TextEncoder().encode(text);
  const dec = new TextDecoder();
  const valid = facets
    .filter(
      (f) =>
        f?.index &&
        f.index.byteStart >= 0 &&
        f.index.byteEnd <= bytes.length &&
        f.index.byteStart < f.index.byteEnd &&
        f.features?.length,
    )
    .sort((a, b) => a.index.byteStart - b.index.byteStart);

  const out = [];
  let cursor = 0;
  for (const f of valid) {
    const { byteStart: s, byteEnd: e } = f.index;
    if (s < cursor) continue;
    if (s > cursor) out.push({ type: 'text', text: dec.decode(bytes.slice(cursor, s)) });
    const label = dec.decode(bytes.slice(s, e));
    const feat = f.features[0];
    if (feat.$type === 'app.bsky.richtext.facet#link' && feat.uri) {
      out.push({ type: 'link', text: label, href: feat.uri });
    } else if (feat.$type === 'app.bsky.richtext.facet#mention' && feat.did) {
      out.push({ type: 'link', text: label, href: `https://bsky.app/profile/${encodeURIComponent(feat.did)}` });
    } else if (feat.$type === 'app.bsky.richtext.facet#tag' && feat.tag) {
      out.push({ type: 'link', text: label, href: `https://bsky.app/hashtag/${encodeURIComponent(feat.tag)}` });
    } else {
      out.push({ type: 'text', text: label });
    }
    cursor = e;
  }
  if (cursor < bytes.length) out.push({ type: 'text', text: dec.decode(bytes.slice(cursor)) });
  return out;
}
