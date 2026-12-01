import {
  MAX_FETCHED_QUOTES,
  MAX_VISUALISED_QUOTES,
  buildCanonicalBskyUrl,
  computeEngagementScore,
  sampleEvenly,
  sortQuotesAscending,
} from './parser.js';

const API_BASE = 'https://public.api.bsky.app/xrpc';
const TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 1_200;
const CONCURRENCY = 5;
const CACHE_V = 1;
const CACHE_PREFIX = `orbit:v${CACHE_V}:`;
const HANDLE_PREFIX = `orbit:v${CACHE_V}:did:`;
const CACHE_TTL = 10 * 60 * 1000;
const HANDLE_TTL = 24 * 60 * 60 * 1000;
const CACHE_MAX = 1_450_000;

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN', retryable = true } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });
}

async function fetchJson(path, { signal, timeoutMs = TIMEOUT_MS } = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort('timeout'), timeoutMs);
    const onAbort = () => ctrl.abort('parent');
    if (signal?.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetch(`${API_BASE}/${path}`, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      });

      if (res.status === 429 && attempt === 0) {
        const ra = Number(res.headers.get('retry-after'));
        const delay = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 5000) : RETRY_DELAY_MS;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        await sleep(delay, signal);
        continue;
      }

      if (!res.ok) {
        let detail = '';
        try {
          detail = (await res.json())?.message || '';
        } catch { /* ignore */ }
        if (res.status === 429) {
          throw new ApiError('Bluesky rate-limited this browser after a retry. Wait a few seconds and try again.', { status: 429, code: 'RATE_LIMITED' });
        }
        if (res.status === 400 || res.status === 404) {
          throw new ApiError(detail || 'That post or handle could not be found on Bluesky.', { status: res.status, code: 'NOT_FOUND', retryable: false });
        }
        throw new ApiError(detail || `Bluesky returned HTTP ${res.status}. Try again shortly.`, { status: res.status, code: 'HTTP_ERROR' });
      }
      return await res.json();
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (err?.name === 'AbortError' || ctrl.signal.reason === 'timeout') {
        throw new ApiError('A request to Bluesky timed out after 10 seconds. Check your connection and retry.', { code: 'TIMEOUT' });
      }
      throw new ApiError('Could not reach Bluesky public API. Check your network connection and retry.', { code: 'NETWORK' });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new ApiError('Request failed after retry.');
}

function normaliseRecord(rec) {
  if (rec?.$type !== 'app.bsky.embed.record#viewRecord') return null;
  return {
    uri: rec.uri || '',
    url: buildCanonicalBskyUrl(rec.uri, rec.author?.handle),
    author: { handle: rec.author?.handle || '', displayName: rec.author?.displayName || rec.author?.handle || '' },
    text: rec.value?.text || '',
  };
}

function normaliseEmbed(embed) {
  if (!embed || typeof embed !== 'object') return null;
  const t = embed.$type || '';
  if (t === 'app.bsky.embed.images#view' && Array.isArray(embed.images)) {
    return { kind: 'images', images: embed.images.slice(0, 4).map((i) => ({ thumb: i.thumb || i.fullsize || '', fullsize: i.fullsize || i.thumb || '', alt: i.alt || '' })) };
  }
  if (t === 'app.bsky.embed.external#view' && embed.external) {
    const e = embed.external;
    return { kind: 'external', uri: e.uri || '', title: e.title || '', description: e.description || '', thumb: e.thumb || '' };
  }
  if (t === 'app.bsky.embed.video#view') {
    return { kind: 'video', thumbnail: embed.thumbnail || '', alt: embed.alt || 'Video attachment' };
  }
  if (t === 'app.bsky.embed.recordWithMedia#view') {
    return { kind: 'recordWithMedia', media: normaliseEmbed(embed.media), record: normaliseRecord(embed.record?.record || embed.record) };
  }
  if (t === 'app.bsky.embed.record#view') {
    const record = normaliseRecord(embed.record);
    return record ? { kind: 'record', record } : null;
  }
  return null;
}

export function normalisePostView(post) {
  if (!post?.uri || !post.author) return null;
  const counts = {
    likes: Number(post.likeCount) || 0,
    reposts: Number(post.repostCount) || 0,
    replies: Number(post.replyCount) || 0,
    quotes: Number(post.quoteCount) || 0,
  };
  const handle = post.author.handle || post.author.did || 'unknown';
  return {
    uri: post.uri,
    url: buildCanonicalBskyUrl(post.uri, post.author.handle),
    author: { did: post.author.did || '', handle, displayName: post.author.displayName || handle, avatar: post.author.avatar || '' },
    text: post.record?.text || '',
    facets: Array.isArray(post.record?.facets) ? post.record.facets : [],
    embed: normaliseEmbed(post.embed),
    createdAt: post.record?.createdAt || post.indexedAt || '',
    indexedAt: post.indexedAt || post.record?.createdAt || '',
    counts,
    score: computeEngagementScore(counts),
  };
}

export function normaliseReplyTree(threadNode, { maxDepth, maxNodes }) {
  let loadedCount = 0;
  let unavailableCount = 0;
  let cappedCount = 0;

  function walk(rawReplies, depth) {
    if (!Array.isArray(rawReplies) || !rawReplies.length) return [];
    const out = [];
    for (const item of rawReplies) {
      if (!item?.post || item.$type === 'app.bsky.feed.defs#notFoundPost' || item.$type === 'app.bsky.feed.defs#blockedPost') {
        unavailableCount += 1;
        continue;
      }
      if (depth > maxDepth || loadedCount >= maxNodes) {
        cappedCount += 1 + (Number(item.post.replyCount) || 0);
        continue;
      }
      const post = normalisePostView(item.post);
      if (!post) continue;
      loadedCount += 1;
      const rawSub = Array.isArray(item.replies) ? item.replies : [];
      const children = depth < maxDepth ? walk(rawSub, depth + 1) : [];
      const moreReplies = Math.max(
        depth >= maxDepth ? Math.max(post.counts.replies, rawSub.length) : 0,
        Math.max(0, post.counts.replies - children.length),
      );
      out.push({ post, depth, children, moreReplies });
    }
    return out;
  }

  const replies = walk(threadNode?.replies, 1);
  const rootReported = Number(threadNode?.post?.replyCount) || 0;
  return {
    replies,
    loadedCount,
    unavailableCount,
    moreReplies: Math.max(cappedCount, Math.max(0, rootReported - replies.length - unavailableCount)),
  };
}

export function readCachedAtUri(parsed) {
  if (parsed.isDid && parsed.atUri) return parsed.atUri;
  try {
    const entry = JSON.parse(localStorage.getItem(HANDLE_PREFIX + parsed.actor.toLowerCase()) || 'null');
    if (entry?.did && Date.now() - entry.savedAt <= HANDLE_TTL) {
      return `at://${entry.did}/app.bsky.feed.post/${parsed.rkey}`;
    }
  } catch { /* ignore */ }
  return null;
}

export async function resolveAtUri(parsed, { signal } = {}) {
  if (parsed.isDid && parsed.atUri) return parsed.atUri;
  const data = await fetchJson(`com.atproto.identity.resolveHandle?handle=${encodeURIComponent(parsed.actor)}`, { signal });
  if (!data?.did) {
    throw new ApiError(`Handle @${parsed.actor} could not be resolved.`, { code: 'NOT_FOUND', retryable: false });
  }
  try {
    localStorage.setItem(HANDLE_PREFIX + parsed.actor.toLowerCase(), JSON.stringify({ did: data.did, savedAt: Date.now() }));
  } catch { /* ignore */ }
  return `at://${data.did}/app.bsky.feed.post/${parsed.rkey}`;
}

export async function fetchPostThread(uri, { signal } = {}) {
  const data = await fetchJson(`app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}&depth=10&parentHeight=0`, { signal });
  const thread = data?.thread;
  if (!thread || thread.$type === 'app.bsky.feed.defs#notFoundPost') {
    throw new ApiError('That Bluesky post was not found or has been deleted.', { code: 'NOT_FOUND', retryable: false });
  }
  if (thread.$type === 'app.bsky.feed.defs#blockedPost') {
    throw new ApiError('That Bluesky post is blocked or unavailable.', { code: 'BLOCKED', retryable: false });
  }
  if (!thread.post) throw new ApiError('Bluesky returned an unexpected empty thread payload.', { code: 'EMPTY' });
  return thread;
}

export async function fetchAllQuotes(uri, { signal, onPage } = {}) {
  const collected = [];
  let unavailable = 0;
  let cursor = '';
  let hitCap = false;

  while (collected.length < MAX_FETCHED_QUOTES) {
    const qs = new URLSearchParams({ uri, limit: '100' });
    if (cursor) qs.set('cursor', cursor);
    const data = await fetchJson(`app.bsky.feed.getQuotes?${qs}`, { signal });
    const posts = Array.isArray(data?.posts) ? data.posts : [];
    for (const raw of posts) {
      if (collected.length >= MAX_FETCHED_QUOTES) {
        hitCap = true;
        break;
      }
      const norm = normalisePostView(raw);
      if (norm) collected.push(norm);
      else unavailable += 1;
    }
    onPage?.({ fetched: collected.length });
    if (!data?.cursor || !posts.length) break;
    if (collected.length >= MAX_FETCHED_QUOTES) {
      hitCap = true;
      break;
    }
    cursor = data.cursor;
  }
  return { posts: collected, unavailable, hitCap };
}

async function runPool(items, limit, worker, signal) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length && !signal?.aborted) {
        const idx = i;
        i += 1;
        await worker(items[idx], idx);
      }
    }),
  );
}

export function readThreadCache(uri) {
  try {
    const entry = JSON.parse(localStorage.getItem(CACHE_PREFIX + uri) || 'null');
    if (!entry || entry.version !== CACHE_V || !entry.data) return null;
    if (Date.now() - entry.savedAt > CACHE_TTL) {
      localStorage.removeItem(CACHE_PREFIX + uri);
      return null;
    }
    return entry.data;
  } catch {
    return null;
  }
}

export function writeThreadCache(uri, data) {
  try {
    const json = JSON.stringify({ version: CACHE_V, savedAt: Date.now(), data });
    if (json.length > CACHE_MAX) return false;
    localStorage.setItem(CACHE_PREFIX + uri, json);
    return true;
  } catch {
    return false;
  }
}

export async function loadOrbitThread(
  parsed,
  { signal, onProgress, onCentreReady, onQuotesReady, onQuoteRepliesReady, onPartialError } = {},
) {
  const t0 = performance.now();
  const perf = { startedAt: t0, resolvedMs: 0, centreMs: 0, quotesMs: 0, totalMs: 0, fromCache: false, quoteReplyRequests: 0 };

  const atUri = await resolveAtUri(parsed, { signal });
  perf.resolvedMs = Math.round(performance.now() - t0);

  let centreData = null;
  let quotesResult = null;
  let quoteErr = null;

  const centreP = fetchPostThread(atUri, { signal }).then((thread) => {
    centreData = {
      uri: atUri,
      root: normalisePostView(thread.post),
      replyTree: normaliseReplyTree(thread, { maxDepth: 8, maxNodes: 250 }),
    };
    perf.centreMs = Math.round(performance.now() - t0);
    onCentreReady?.(centreData, perf);
  });

  const quotesP = fetchAllQuotes(atUri, {
    signal,
    onPage: ({ fetched }) => onProgress?.(`Loading quotes (${fetched} found)...`),
  })
    .then((res) => {
      quotesResult = res;
      perf.quotesMs = Math.round(performance.now() - t0);
    })
    .catch((err) => {
      if (err?.name === 'AbortError') throw err;
      quoteErr = err;
    });

  await Promise.all([centreP, quotesP]);
  if (quoteErr) onPartialError?.(quoteErr);

  const rawQuotes = quotesResult?.posts || [];
  const sorted = sortQuotesAscending(rawQuotes);
  const { items: sampledQuotes, sampled } = sampleEvenly(sorted, MAX_VISUALISED_QUOTES);
  const unavailableQuotes = quotesResult
    ? Math.max(quotesResult.unavailable, !quotesResult.hitCap ? Math.max(0, centreData.root.counts.quotes - rawQuotes.length) : 0)
    : 0;

  const quotes = sampledQuotes.map((post, idx) => ({
    rank: idx + 1,
    post,
    replyTree: { replies: [], loadedCount: 0, unavailableCount: 0, moreReplies: 0 },
    repliesLoaded: post.counts.replies === 0,
    repliesError: false,
  }));

  const state = {
    uri: atUri,
    root: centreData.root,
    replyTree: centreData.replyTree,
    quotes,
    meta: {
      fetchedQuotes: rawQuotes.length,
      visualisedQuotes: quotes.length,
      totalQuotesReported: Math.max(centreData.root.counts.quotes, rawQuotes.length),
      sampled,
      hitFetchCap: Boolean(quotesResult?.hitCap),
      unavailableQuotes,
    },
  };
  onQuotesReady?.(state, perf);

  const needing = quotes.filter((q) => q.post.counts.replies > 0);
  let done = 0;
  let failed = 0;
  if (needing.length) {
    onProgress?.(`Loading reply clusters (0 of ${needing.length})...`);
    await runPool(
      needing,
      CONCURRENCY,
      async (q) => {
        perf.quoteReplyRequests += 1;
        try {
          const thread = await fetchPostThread(q.post.uri, { signal });
          q.replyTree = normaliseReplyTree(thread, { maxDepth: 8, maxNodes: 120 });
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
          q.repliesError = true;
          failed += 1;
        }
        q.repliesLoaded = true;
        done += 1;
        onQuoteRepliesReady?.(q, state);
        onProgress?.(`Loading reply clusters (${done} of ${needing.length})...`);
      },
      signal,
    );
  }

  if (failed > 0) {
    onPartialError?.(new ApiError(`${failed} quote reply ${failed === 1 ? 'thread' : 'threads'} could not be loaded. Everything else is shown.`, { code: 'PARTIAL_REPLIES' }));
  }

  perf.totalMs = Math.round(performance.now() - t0);
  if (!quoteErr) writeThreadCache(atUri, state);
  return { state, perf };
}
