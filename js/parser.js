export const MAX_FETCHED_QUOTES = 300;
export const INITIAL_DIRECT_REPLIES = 20;
export const INITIAL_QUOTES = 25;
export const INITIAL_REPLY_DEPTH = 2;
export const INITIAL_CHILDREN_PER_BRANCH = 3;

export const HERO_EXAMPLE_URL =
  'https://bsky.app/profile/atmospheregroups.org/post/3n3my6azrwc2b';
export const REPLIES_EXAMPLE_URL =
  'https://bsky.app/profile/bsky.app/post/3n25midjy722x';

export const VALID_SORTS = ['engaged', 'replied', 'oldest', 'newest'];
export const VALID_FILTERS = ['all', 'with-replies', 'without-replies'];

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

export function getPostTimestamp(post) {
  const raw = post?.createdAt || post?.indexedAt || '';
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function comparePosts(a, b, sort = 'engaged') {
  const scoreA = Number(a?.score) || 0;
  const scoreB = Number(b?.score) || 0;
  const repA = Number(a?.counts?.replies) || 0;
  const repB = Number(b?.counts?.replies) || 0;
  const timeA = getPostTimestamp(a);
  const timeB = getPostTimestamp(b);
  const uriA = String(a?.uri || '');
  const uriB = String(b?.uri || '');

  if (sort === 'replied') {
    if (repA !== repB) return repB - repA;
    if (scoreA !== scoreB) return scoreB - scoreA;
    if (timeA !== timeB) return timeA - timeB;
    return uriA.localeCompare(uriB);
  }
  if (sort === 'oldest') {
    if (timeA !== timeB) return timeA - timeB;
    return uriA.localeCompare(uriB);
  }
  if (sort === 'newest') {
    if (timeA !== timeB) return timeB - timeA;
    return uriA.localeCompare(uriB);
  }
  // Default: engaged (descending score, tie-break earlier indexedAt/createdAt)
  if (scoreA !== scoreB) return scoreB - scoreA;
  const idxA = a?.indexedAt ? Date.parse(a.indexedAt) || 0 : timeA;
  const idxB = b?.indexedAt ? Date.parse(b.indexedAt) || 0 : timeB;
  if (idxA !== idxB) return idxA - idxB;
  return uriA.localeCompare(uriB);
}

export function sortQuotes(quotes, sort = 'engaged') {
  return [...quotes].sort((a, b) => comparePosts(a.post || a, b.post || b, sort));
}

function sortChildBranches(children) {
  if (!Array.isArray(children) || !children.length) return [];
  return [...children]
    .sort((a, b) => comparePosts(a.post, b.post, 'oldest'))
    .map((child) => ({
      ...child,
      children: sortChildBranches(child.children),
    }));
}

export function sortDirectReplies(nodes, { sort = 'engaged', rootAuthorDid = '' } = {}) {
  if (!Array.isArray(nodes) || !nodes.length) return [];
  const pinSelfReplies = Boolean(rootAuthorDid) && (sort === 'engaged' || sort === 'replied');
  const pinned = [];
  const rest = [];

  for (const node of nodes) {
    const withSortedChildren = {
      ...node,
      children: sortChildBranches(node.children),
    };
    if (pinSelfReplies && node.post?.author?.did === rootAuthorDid) {
      pinned.push(withSortedChildren);
    } else {
      rest.push(withSortedChildren);
    }
  }

  pinned.sort((a, b) => comparePosts(a.post, b.post, 'oldest'));
  rest.sort((a, b) => comparePosts(a.post, b.post, sort));
  return [...pinned, ...rest];
}

export function matchesReplyFilter(post, filter = 'all', loadedChildrenCount = 0) {
  const replies = Math.max(Number(post?.counts?.replies) || 0, Number(loadedChildrenCount) || 0);
  if (filter === 'with-replies') return replies > 0;
  if (filter === 'without-replies') return replies === 0;
  return true;
}

export function normaliseSearchQuery(rawQuery) {
  return String(rawQuery || '').trim().toLowerCase();
}

export function matchesPostSearch(post, rawQuery) {
  const q = normaliseSearchQuery(rawQuery);
  if (!q) return true;
  if (!post) return false;

  const text = String(post.text || '').toLowerCase();
  const displayName = String(post.author?.displayName || '').toLowerCase();
  const handle = String(post.author?.handle || '').toLowerCase();
  const atHandle = `@${handle}`;
  const stripped = q.startsWith('@') ? q.slice(1) : q;

  return (
    text.includes(q) ||
    displayName.includes(q) ||
    atHandle.includes(q) ||
    (stripped.length > 0 && handle.includes(stripped))
  );
}

export function findSearchMatchRanges(text, rawQuery) {
  const source = String(text || '');
  const q = normaliseSearchQuery(rawQuery);
  if (!source || !q) return [];

  const lower = source.toLowerCase();
  const ranges = [];
  let pos = 0;
  while (pos < lower.length) {
    const idx = lower.indexOf(q, pos);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + q.length });
    pos = idx + q.length;
  }
  return ranges;
}

export function filterReplyTree(nodes, { query = '', filter = 'all', isTopLevel = true } = {}) {
  const q = normaliseSearchQuery(query);
  const out = [];
  let matchCount = 0;
  let directMatchCount = 0;
  let nestedMatchCount = 0;

  for (const node of nodes || []) {
    if (isTopLevel && !matchesReplyFilter(node.post, filter, node.children?.length || 0)) {
      continue;
    }

    const childResult = filterReplyTree(node.children || [], {
      query: q,
      filter: 'all',
      isTopLevel: false,
    });

    const selfMatches = q ? matchesPostSearch(node.post, q) : true;
    const hasMatchingDescendant = childResult.matchCount > 0;

    if (!q || selfMatches || hasMatchingDescendant) {
      if (q) {
        if (selfMatches) {
          matchCount += 1;
          if (isTopLevel) directMatchCount += 1;
          else nestedMatchCount += 1;
        }
        matchCount += childResult.matchCount;
        nestedMatchCount += childResult.matchCount;
      } else {
        matchCount += 1 + childResult.matchCount;
        if (isTopLevel) directMatchCount += 1;
        else nestedMatchCount += 1;
        nestedMatchCount += childResult.nestedMatchCount;
      }

      out.push({
        ...node,
        selfMatches: Boolean(q && selfMatches),
        hasMatchingDescendant: Boolean(q && hasMatchingDescendant),
        children: q ? childResult.nodes : node.children || [],
      });
    }
  }

  return { nodes: out, matchCount, directMatchCount, nestedMatchCount };
}

export function filterQuotes(quotes, { query = '', filter = 'all' } = {}) {
  const q = normaliseSearchQuery(query);
  const items = [];
  let quoteMatches = 0;
  let quoteReplyMatches = 0;
  let unloadedWithRepliesCount = 0;

  for (const quote of quotes || []) {
    if (quote.post.counts.replies > 0 && !quote.repliesLoaded) {
      unloadedWithRepliesCount += 1;
    }

    if (!matchesReplyFilter(quote.post, filter, quote.replyTree?.replies?.length || 0)) {
      continue;
    }

    const selfMatches = q ? matchesPostSearch(quote.post, q) : true;
    let matchingReplyTree = quote.replyTree;
    let replyMatchCount = 0;

    if (q && quote.repliesLoaded && quote.replyTree?.replies?.length) {
      const res = filterReplyTree(quote.replyTree.replies, {
        query: q,
        filter: 'all',
        isTopLevel: false,
      });
      matchingReplyTree = { ...quote.replyTree, replies: res.nodes };
      replyMatchCount = res.matchCount;
    }

    if (!q || selfMatches || replyMatchCount > 0) {
      if (q && selfMatches) quoteMatches += 1;
      if (q && replyMatchCount > 0) quoteReplyMatches += replyMatchCount;
      items.push({
        quote,
        selfMatches: Boolean(q && selfMatches),
        replyMatchCount,
        matchingReplyTree,
      });
    }
  }

  return {
    items,
    quoteMatches: q ? quoteMatches : items.length,
    quoteReplyMatches,
    unloadedWithRepliesCount,
  };
}

export function parseUrlState(search = '') {
  const params = new URLSearchParams(search);
  const url = (params.get('url') || '').trim();
  const q = (params.get('q') || '').trim();
  const rawSort = (params.get('sort') || 'engaged').trim();
  const rawFilter = (params.get('filter') || 'all').trim();
  return {
    url,
    q,
    sort: VALID_SORTS.includes(rawSort) ? rawSort : 'engaged',
    filter: VALID_FILTERS.includes(rawFilter) ? rawFilter : 'all',
  };
}

export function buildUrlSearch({ url = '', q = '', sort = 'engaged', filter = 'all' } = {}) {
  const params = new URLSearchParams();
  if (url) params.set('url', url);
  const trimmedQ = String(q || '').trim();
  if (trimmedQ) params.set('q', trimmedQ);
  if (sort && sort !== 'engaged' && VALID_SORTS.includes(sort)) {
    params.set('sort', sort);
  }
  if (filter && filter !== 'all' && VALID_FILTERS.includes(filter)) {
    params.set('filter', filter);
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

function collectAuthorsFromTree(nodes, set) {
  for (const node of nodes || []) {
    const id = node.post?.author?.did || node.post?.author?.handle;
    if (id) set.add(id);
    if (node.children?.length) collectAuthorsFromTree(node.children, set);
  }
}

export function computeThreadSummary(threadState) {
  if (!threadState?.root) return null;
  const { root, replyTree, quotes = [], meta = {} } = threadState;
  const directLoaded = replyTree?.replies?.length || 0;
  const totalLoadedDirectTree = replyTree?.loadedCount || 0;
  const nestedLoaded = Math.max(0, totalLoadedDirectTree - directLoaded);
  const directReported = Math.max(Number(root.counts?.replies) || 0, directLoaded);

  let quoteRepliesTotal = 0;
  let unloadedQuotesWithReplies = 0;
  let loadedQuoteThreadsCount = 0;
  let totalQuotesWithReplies = 0;

  const authors = new Set();
  const rootId = root.author?.did || root.author?.handle;
  if (rootId) authors.add(rootId);
  collectAuthorsFromTree(replyTree?.replies || [], authors);

  for (const q of quotes) {
    const rc = Number(q.post?.counts?.replies) || 0;
    quoteRepliesTotal += rc;
    if (rc > 0) {
      totalQuotesWithReplies += 1;
      if (q.repliesLoaded) loadedQuoteThreadsCount += 1;
      else unloadedQuotesWithReplies += 1;
    }
    const id = q.post?.author?.did || q.post?.author?.handle;
    if (id) authors.add(id);
    if (q.repliesLoaded && q.replyTree?.replies?.length) {
      collectAuthorsFromTree(q.replyTree.replies, authors);
    }
  }

  const byEngaged = sortQuotes(quotes, 'engaged');
  const byReplied = sortQuotes(
    quotes.filter((q) => (q.post?.counts?.replies || 0) > 0),
    'replied',
  );

  return {
    directReported,
    directLoaded,
    nestedLoaded,
    quoteCount: quotes.length,
    quoteReported: Math.max(Number(meta.totalQuotesReported) || 0, quotes.length),
    unavailableQuotes: Number(meta.unavailableQuotes) || 0,
    hitFetchCap: Boolean(meta.hitFetchCap),
    quoteRepliesTotal,
    uniqueAuthors: authors.size,
    mostEngagedQuote: byEngaged[0] || null,
    mostRepliedQuote: byReplied[0] || null,
    notableQuotes: byEngaged.slice(0, 3),
    unloadedQuotesWithReplies,
    loadedQuoteThreadsCount,
    totalQuotesWithReplies,
  };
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
