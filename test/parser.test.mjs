import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCanonicalBskyUrl,
  buildUrlSearch,
  computeEngagementScore,
  computeThreadSummary,
  describeDiscussionBalance,
  filterQuotes,
  filterReplyTree,
  findSearchMatchRanges,
  formatCountWithUnit,
  formatDirectSectionCount,
  formatQuoteMatchContext,
  formatQuoteSearchHeader,
  formatQuotesSectionCount,
  formatReplyBreakdown,
  formatSearchStatus,
  matchesPostSearch,
  matchesReplyFilter,
  parseBlueskyPostInput,
  parseFacetSegments,
  parseUrlState,
  pluralise,
  sortDirectReplies,
  sortQuotes,
} from '../js/parser.js';

function makePost(overrides = {}) {
  const counts = {
    likes: 0,
    reposts: 0,
    replies: 0,
    quotes: 0,
    ...(overrides.counts || {}),
  };
  return {
    uri: overrides.uri || 'at://did:plc:test/app.bsky.feed.post/1',
    url: overrides.url || 'https://bsky.app/profile/test.bsky.social/post/1',
    author: {
      did: 'did:plc:test',
      handle: 'test.bsky.social',
      displayName: 'Test User',
      avatar: '',
      ...(overrides.author || {}),
    },
    text: overrides.text ?? 'Hello Bluesky',
    facets: overrides.facets || [],
    embed: overrides.embed || null,
    createdAt: overrides.createdAt || '2026-01-01T12:00:00Z',
    indexedAt: overrides.indexedAt || overrides.createdAt || '2026-01-01T12:00:00Z',
    counts,
    score: overrides.score ?? computeEngagementScore(counts),
  };
}

test('accepts standard bsky.app post URLs with handles and DIDs', () => {
  const r1 = parseBlueskyPostInput(
    'https://bsky.app/profile/atmospheregroups.org/post/3n3my6azrwc2b',
  );
  assert.equal(r1.ok, true);
  assert.equal(r1.actor, 'atmospheregroups.org');
  assert.equal(r1.isDid, false);
  assert.equal(r1.rkey, '3n3my6azrwc2b');
  assert.equal(r1.atUri, null);

  const r2 = parseBlueskyPostInput(
    'https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3n25midjy722x',
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.isDid, true);
  assert.equal(
    r2.atUri,
    'at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3n25midjy722x',
  );
});

test('accepts bsky.app URLs with query strings, fragments, www, and trailing slash', () => {
  const r = parseBlueskyPostInput(
    '  https://www.bsky.app/profile/bsky.app/post/3n25midjy722x/?ref=share&utm_source=test#top  ',
  );
  assert.equal(r.ok, true);
  assert.equal(r.actor, 'bsky.app');
  assert.equal(r.rkey, '3n25midjy722x');
});

test('accepts raw at:// URIs', () => {
  const r = parseBlueskyPostInput(
    'at://did:plc:epbi6paber3mxm7237xkwvj5/app.bsky.feed.post/3n3my6azrwc2b',
  );
  assert.equal(r.ok, true);
  assert.equal(r.isDid, true);
  assert.equal(r.actor, 'did:plc:epbi6paber3mxm7237xkwvj5');
  assert.equal(r.rkey, '3n3my6azrwc2b');
  assert.equal(
    r.atUri,
    'at://did:plc:epbi6paber3mxm7237xkwvj5/app.bsky.feed.post/3n3my6azrwc2b',
  );
});

test('rejects invalid URLs, wrong hosts, profile-only URLs, and junk', () => {
  const badInputs = [
    '',
    '   ',
    'not a url at all',
    'https://twitter.com/jack/status/12345',
    'https://bsky.app/profile/bsky.app',
    'https://bsky.app/profile/bsky.app/lists/123',
    'https://bsky.app/profile/not-a-handle/post/abc',
    'at://did:plc:abc/app.bsky.actor.profile/self',
    'at://notadid/app.bsky.feed.post/abc',
    'javascript:alert(1)',
  ];
  for (const input of badInputs) {
    const res = parseBlueskyPostInput(input);
    assert.equal(res.ok, false, `Expected failure for: ${JSON.stringify(input)}`);
    assert.ok(res.error && res.error.length > 5);
  }
});

test('computes transparent engagement score accurately', () => {
  assert.equal(
    computeEngagementScore({ likes: 26, reposts: 3, replies: 1, quotes: 2 }),
    26 + 2 * 3 + 3 * 1 + 2 * 2,
  );
  assert.equal(computeEngagementScore({}), 0);
});

test('sorts quotes by engaged, replied, oldest, and newest with deterministic tie-breakers', () => {
  const quotes = [
    { post: makePost({ uri: 'q-b', score: 10, counts: { replies: 1 }, createdAt: '2026-01-02T00:00:00Z' }) },
    { post: makePost({ uri: 'q-a', score: 10, counts: { replies: 5 }, createdAt: '2026-01-01T00:00:00Z' }) },
    { post: makePost({ uri: 'q-c', score: 25, counts: { replies: 2 }, createdAt: '2026-01-03T00:00:00Z' }) },
    { post: makePost({ uri: 'q-d', score: 0, counts: { replies: 0 }, createdAt: '2026-01-04T00:00:00Z' }) },
  ];

  assert.deepEqual(
    sortQuotes(quotes, 'engaged').map((q) => q.post.uri),
    ['q-c', 'q-a', 'q-b', 'q-d'],
  );
  assert.deepEqual(
    sortQuotes(quotes, 'replied').map((q) => q.post.uri),
    ['q-a', 'q-c', 'q-b', 'q-d'],
  );
  assert.deepEqual(
    sortQuotes(quotes, 'oldest').map((q) => q.post.uri),
    ['q-a', 'q-b', 'q-c', 'q-d'],
  );
  assert.deepEqual(
    sortQuotes(quotes, 'newest').map((q) => q.post.uri),
    ['q-d', 'q-c', 'q-b', 'q-a'],
  );
});

test('sorts direct replies pinning root-author self-replies chronologically under engaged and replied', () => {
  const nodes = [
    {
      post: makePost({
        uri: 'r-other-high',
        author: { did: 'did:plc:other', handle: 'other.dev' },
        score: 100,
        createdAt: '2026-01-01T12:01:00Z',
      }),
      depth: 1,
      children: [
        { post: makePost({ uri: 'c-2', createdAt: '2026-01-01T12:05:00Z' }), depth: 2, children: [] },
        { post: makePost({ uri: 'c-1', createdAt: '2026-01-01T12:02:00Z' }), depth: 2, children: [] },
      ],
    },
    {
      post: makePost({
        uri: 'r-self-2',
        author: { did: 'did:plc:root', handle: 'root.dev' },
        score: 2,
        createdAt: '2026-01-01T12:03:00Z',
      }),
      depth: 1,
      children: [],
    },
    {
      post: makePost({
        uri: 'r-self-1',
        author: { did: 'did:plc:root', handle: 'root.dev' },
        score: 1,
        createdAt: '2026-01-01T12:00:30Z',
      }),
      depth: 1,
      children: [],
    },
  ];

  const byEngaged = sortDirectReplies(nodes, { sort: 'engaged', rootAuthorDid: 'did:plc:root' });
  assert.deepEqual(
    byEngaged.map((n) => n.post.uri),
    ['r-self-1', 'r-self-2', 'r-other-high'],
  );
  assert.deepEqual(
    byEngaged[2].children.map((c) => c.post.uri),
    ['c-1', 'c-2'],
  );

  const byNewest = sortDirectReplies(nodes, { sort: 'newest', rootAuthorDid: 'did:plc:root' });
  assert.deepEqual(
    byNewest.map((n) => n.post.uri),
    ['r-self-2', 'r-other-high', 'r-self-1'],
  );
});

test('filters posts by reply presence accurately', () => {
  const withRep = makePost({ counts: { replies: 3 } });
  const withoutRep = makePost({ counts: { replies: 0 } });

  assert.equal(matchesReplyFilter(withRep, 'all'), true);
  assert.equal(matchesReplyFilter(withoutRep, 'all'), true);
  assert.equal(matchesReplyFilter(withRep, 'with-replies'), true);
  assert.equal(matchesReplyFilter(withoutRep, 'with-replies'), false);
  assert.equal(matchesReplyFilter(withRep, 'without-replies'), false);
  assert.equal(matchesReplyFilter(withoutRep, 'without-replies'), true);
});

test('matches search across post text, display name, handle, and @handle case-insensitively', () => {
  const post = makePost({
    text: 'Federated groups need portable moderation.',
    author: { did: 'did:plc:divy', handle: 'divy.zone', displayName: 'Divy Srivastava' },
  });

  assert.equal(matchesPostSearch(post, 'MODERATION'), true);
  assert.equal(matchesPostSearch(post, 'srivastava'), true);
  assert.equal(matchesPostSearch(post, 'divy.zone'), true);
  assert.equal(matchesPostSearch(post, '@divy'), true);
  assert.equal(matchesPostSearch(post, 'nonexistent phrase'), false);

  assert.deepEqual(findSearchMatchRanges('Hello World, hello!', 'hello'), [
    { start: 0, end: 5 },
    { start: 13, end: 18 },
  ]);
});

test('filters reply trees preserving ancestor chain when a nested reply matches', () => {
  const tree = [
    {
      post: makePost({ uri: 'top-1', text: 'General comment', counts: { replies: 1 } }),
      depth: 1,
      children: [
        {
          post: makePost({ uri: 'nested-1', text: 'Mentions federation protocol' }),
          depth: 2,
          children: [],
        },
      ],
    },
    {
      post: makePost({ uri: 'top-2', text: 'Unrelated post', counts: { replies: 0 } }),
      depth: 1,
      children: [],
    },
  ];

  const res = filterReplyTree(tree, { query: 'federation', filter: 'all' });
  assert.equal(res.nodes.length, 1);
  assert.equal(res.nodes[0].post.uri, 'top-1');
  assert.equal(res.nodes[0].selfMatches, false);
  assert.equal(res.nodes[0].hasMatchingDescendant, true);
  assert.equal(res.nodes[0].children.length, 1);
  assert.equal(res.matchCount, 1);
});

test('filters quotes including loaded quote replies and reports unloaded quote threads', () => {
  const quotes = [
    {
      post: makePost({ uri: 'q-1', text: 'Great announcement', counts: { replies: 2 } }),
      repliesLoaded: true,
      replyTree: {
        replies: [
          {
            post: makePost({ uri: 'qr-1', text: 'Specifically about lexical search' }),
            depth: 1,
            children: [],
          },
        ],
        loadedCount: 1,
      },
    },
    {
      post: makePost({ uri: 'q-2', text: 'Another quote', counts: { replies: 4 } }),
      repliesLoaded: false,
      replyTree: { replies: [], loadedCount: 0 },
    },
  ];

  const res = filterQuotes(quotes, { query: 'lexical', filter: 'all' });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].quote.post.uri, 'q-1');
  assert.equal(res.quoteMatches, 0);
  assert.equal(res.quoteReplyMatches, 1);
  assert.equal(res.unloadedWithRepliesCount, 1);
});

test('parses and serialises URL state while keeping clean ?url= links for defaults', () => {
  const clean = buildUrlSearch({
    url: 'https://bsky.app/profile/bsky.app/post/3n25midjy722x',
    q: '',
    sort: 'engaged',
    filter: 'all',
  });
  assert.equal(
    clean,
    '?url=https%3A%2F%2Fbsky.app%2Fprofile%2Fbsky.app%2Fpost%2F3n25midjy722x',
  );

  const custom = buildUrlSearch({
    url: 'https://bsky.app/profile/bsky.app/post/3n25midjy722x',
    q: 'divy',
    sort: 'replied',
    filter: 'with-replies',
  });
  const parsed = parseUrlState(custom);
  assert.deepEqual(parsed, {
    url: 'https://bsky.app/profile/bsky.app/post/3n25midjy722x',
    q: 'divy',
    sort: 'replied',
    filter: 'with-replies',
  });

  const invalid = parseUrlState('?url=abc&sort=bogus&filter=nope');
  assert.equal(invalid.sort, 'engaged');
  assert.equal(invalid.filter, 'all');
});

test('computes factual thread summary metrics and jump anchors', () => {
  const state = {
    root: makePost({
      uri: 'at://did:plc:root/app.bsky.feed.post/root',
      author: { did: 'did:plc:root', handle: 'root.app' },
      counts: { replies: 1, quotes: 2 },
    }),
    replyTree: {
      replies: [
        {
          post: makePost({ uri: 'r1', author: { did: 'did:plc:a', handle: 'a.dev' } }),
          depth: 1,
          children: [
            { post: makePost({ uri: 'r2', author: { did: 'did:plc:b', handle: 'b.dev' } }), depth: 2, children: [] },
          ],
        },
      ],
      loadedCount: 2,
    },
    quotes: [
      {
        post: makePost({
          uri: 'q1',
          author: { did: 'did:plc:c', handle: 'c.dev' },
          counts: { likes: 50, replies: 2 },
        }),
        repliesLoaded: false,
        replyTree: { replies: [], loadedCount: 0 },
      },
      {
        post: makePost({
          uri: 'q2',
          author: { did: 'did:plc:a', handle: 'a.dev' },
          counts: { likes: 5, replies: 8 },
        }),
        repliesLoaded: false,
        replyTree: { replies: [], loadedCount: 0 },
      },
    ],
    meta: { totalQuotesReported: 2, unavailableQuotes: 0, hitFetchCap: false },
  };

  const summary = computeThreadSummary(state);
  assert.equal(summary.directReported, 1);
  assert.equal(summary.nestedLoaded, 1);
  assert.equal(summary.quoteCount, 2);
  assert.equal(summary.quoteRepliesTotal, 10);
  assert.equal(summary.mostRepliedQuote.post.uri, 'q2');
  assert.deepEqual(
    summary.mostDiscussedQuotes.map((q) => q.post.uri),
    ['q2', 'q1'],
  );
  assert.equal(summary.unloadedQuotesWithReplies, 2);
});

test('builds canonical bsky.app URL and splits UTF-8 facets safely', () => {
  assert.equal(
    buildCanonicalBskyUrl(
      'at://did:plc:abc/app.bsky.feed.post/xyz',
      'divy.zone',
    ),
    'https://bsky.app/profile/divy.zone/post/xyz',
  );

  const text = 'Hi \u2601\ufe0f check bsky.app';
  const enc = new TextEncoder();
  const start = enc.encode('Hi \u2601\ufe0f check ').length;
  const end = enc.encode(text).length;
  const segs = parseFacetSegments(text, [
    {
      index: { byteStart: start, byteEnd: end },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://bsky.app' }],
    },
  ]);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].text, 'Hi \u2601\ufe0f check ');
  assert.equal(segs[1].type, 'link');
  assert.equal(segs[1].text, 'bsky.app');
});

test('pluralises engagement metrics and counts accurately', () => {
  assert.equal(pluralise(0, 'reply', 'replies'), 'replies');
  assert.equal(pluralise(1, 'reply', 'replies'), 'reply');
  assert.equal(pluralise(2, 'reply', 'replies'), 'replies');
  assert.equal(formatCountWithUnit(1, 'reply', 'replies'), '1 reply');
  assert.equal(formatCountWithUnit(0, 'reply', 'replies'), '0 replies');
  assert.equal(formatCountWithUnit(1234, 'quote'), '1,234 quotes');
});

test('formats reply breakdowns for singular, plural, zero, nested, and quote-scoped cases', () => {
  assert.equal(formatReplyBreakdown(0, 0), '0 direct replies');
  assert.equal(formatReplyBreakdown(1, 0), '1 direct reply');
  assert.equal(formatReplyBreakdown(2, 0), '2 direct replies');
  assert.equal(formatReplyBreakdown(2), '2 direct replies');
  assert.equal(formatReplyBreakdown(1, 1), '2 replies in this thread (1 direct, 1 nested)');
  assert.equal(formatReplyBreakdown(2, 3), '5 replies in this thread (2 direct, 3 nested)');
  assert.equal(formatReplyBreakdown(0, 1), '1 nested reply');
  assert.equal(formatReplyBreakdown(0, 3), '3 nested replies');

  assert.equal(formatReplyBreakdown(0, 0, { context: 'quote' }), '0 replies to this quote');
  assert.equal(formatReplyBreakdown(1, 0, { context: 'quote' }), '1 direct reply to this quote');
  assert.equal(formatReplyBreakdown(2, 0, { context: 'quote' }), '2 direct replies to this quote');
  assert.equal(
    formatReplyBreakdown(1, 1, { context: 'quote' }),
    '2 replies to this quote (1 direct, 1 nested)',
  );
  assert.equal(
    formatReplyBreakdown(2, 3, { context: 'quote' }),
    '5 replies to this quote (2 direct, 3 nested)',
  );
  assert.equal(formatReplyBreakdown(0, 1, { context: 'quote' }), '1 nested reply to this quote');

  assert.equal(formatQuoteSearchHeader(1, 5), '1 matching reply of 5 in this thread');
  assert.equal(formatQuoteSearchHeader(2, 5), '2 matching replies of 5 in this thread');
  assert.equal(formatQuoteSearchHeader(0, 5), '0 matching replies of 5 in this thread');
  assert.equal(formatQuoteSearchHeader(1, 1), '1 matching reply of 1 in this thread');
  assert.equal(formatQuoteSearchHeader(0, 0), '0 matching replies');

  assert.equal(formatQuotesSectionCount(21, 21, 0), '21');
  assert.equal(formatQuotesSectionCount(27, 28, 1), '27 available of 28');
  assert.equal(formatQuotesSectionCount(0, 0, 0), '0');

  assert.equal(formatDirectSectionCount(0, 0), '0 direct');
  assert.equal(formatDirectSectionCount(1, 0), '1 direct');
  assert.equal(formatDirectSectionCount(81, 92), '81 direct, 92 nested');
});

test('describes discussion balance cleanly from direct and quote counts', () => {
  assert.equal(describeDiscussionBalance(0, 0), 'No direct replies or quote posts yet.');
  assert.equal(describeDiscussionBalance(0, 12), 'All of the discussion is in quote posts.');
  assert.equal(describeDiscussionBalance(12, 0), 'All of the discussion is in direct replies.');
  assert.equal(describeDiscussionBalance(1, 21), 'Most of the discussion is in quote posts.');
  assert.equal(describeDiscussionBalance(81, 27), 'Most of the discussion is in direct replies.');
  assert.equal(
    describeDiscussionBalance(10, 11),
    'The discussion is split between direct replies and quote posts.',
  );
});

test('formats search status sentences and quote reply match context unambiguously', () => {
  assert.equal(
    formatSearchStatus({
      directMatches: 0,
      nestedMatches: 0,
      quoteMatches: 0,
      quoteMatchedOnlyInReplies: 1,
      quoteOnlyReplyMatchCount: 1,
      quoteReplyMatches: 1,
    }),
    '1 quote post matched in a reply.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 0,
      nestedMatches: 0,
      quoteMatches: 1,
      quoteMatchedOnlyInReplies: 1,
      quoteOnlyReplyMatchCount: 1,
      quoteReplyMatches: 1,
    }),
    '2 quote posts match, including 1 matched in a reply.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 0,
      nestedMatches: 0,
      quoteMatches: 2,
      quoteMatchedOnlyInReplies: 2,
      quoteOnlyReplyMatchCount: 3,
      quoteReplyMatches: 3,
    }),
    '4 quote posts match, including 2 matched in replies.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 3,
      nestedMatches: 0,
      quoteMatches: 2,
    }),
    '3 direct replies and 2 quote posts match.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 1,
      nestedMatches: 0,
      quoteMatches: 0,
    }),
    '1 direct reply matches.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 0,
      nestedMatches: 2,
      quoteMatches: 1,
      quoteMatchedOnlyInReplies: 1,
      quoteOnlyReplyMatchCount: 1,
      quoteReplyMatches: 1,
    }),
    '2 nested replies and 2 quote posts match, including 1 quote post matched in a reply.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 0,
      nestedMatches: 0,
      quoteMatches: 0,
      unloadedWithRepliesCount: 4,
    }),
    'No matching posts. Some quote replies are not loaded. Load all quote replies to search them.',
  );

  assert.equal(
    formatSearchStatus({
      directMatches: 0,
      nestedMatches: 0,
      quoteMatches: 1,
      quoteMatchedOnlyInReplies: 1,
      quoteOnlyReplyMatchCount: 1,
      quoteReplyMatches: 1,
      unloadedWithRepliesCount: 3,
      includeUnloadedNote: false,
    }),
    '2 quote posts match, including 1 matched in a reply.',
  );

  assert.equal(formatQuoteMatchContext(0, []), '');
  assert.equal(formatQuoteMatchContext(1, ['nate.id']), 'Matched in a reply by @nate.id');
  assert.equal(formatQuoteMatchContext(2, ['nate.id', 'divy.zone']), 'Matched in 2 replies');
});

test('collects matching reply handles and separates reply-only quote matches', () => {
  const quotes = [
    {
      post: makePost({ uri: 'q-1', text: 'Announcing the website launch', counts: { replies: 1 } }),
      repliesLoaded: true,
      replyTree: {
        replies: [
          {
            post: makePost({
              uri: 'qr-1',
              author: { did: 'did:plc:nate', handle: 'nate.id' },
              text: 'Looking forward to what is next!',
            }),
            depth: 1,
            children: [],
          },
        ],
        loadedCount: 1,
      },
    },
    {
      post: makePost({ uri: 'q-2', text: 'Looking into this today', counts: { replies: 0 } }),
      repliesLoaded: true,
      replyTree: { replies: [], loadedCount: 0 },
    },
  ];

  const res = filterQuotes(quotes, { query: 'Looking', filter: 'all' });
  assert.equal(res.items.length, 2);
  assert.equal(res.quoteMatches, 1);
  assert.equal(res.quoteMatchedOnlyInReplies, 1);
  assert.equal(res.quoteOnlyReplyMatchCount, 1);
  assert.deepEqual(res.items[0].matchingReplyHandles, ['nate.id']);
  assert.equal(res.items[0].selfMatches, false);
  assert.equal(res.items[1].selfMatches, true);
});

test('sorts and filters direct replies across all sort modes and reply filters', () => {
  const nodes = [
    {
      post: makePost({
        uri: 'r-1',
        counts: { likes: 2, replies: 5 },
        createdAt: '2026-01-01T10:00:00Z',
      }),
      depth: 1,
      children: [
        { post: makePost({ uri: 'r-1-c1', text: 'Child mention', createdAt: '2026-01-01T10:05:00Z' }), depth: 2, children: [] },
      ],
    },
    {
      post: makePost({
        uri: 'r-2',
        counts: { likes: 50, replies: 0 },
        createdAt: '2026-01-01T12:00:00Z',
      }),
      depth: 1,
      children: [],
    },
    {
      post: makePost({
        uri: 'r-3',
        counts: { likes: 10, replies: 1 },
        createdAt: '2026-01-01T11:00:00Z',
      }),
      depth: 1,
      children: [],
    },
  ];

  assert.deepEqual(
    sortDirectReplies(nodes, { sort: 'replied' }).map((n) => n.post.uri),
    ['r-1', 'r-3', 'r-2'],
  );
  assert.deepEqual(
    sortDirectReplies(nodes, { sort: 'oldest' }).map((n) => n.post.uri),
    ['r-1', 'r-3', 'r-2'],
  );
  assert.deepEqual(
    sortDirectReplies(nodes, { sort: 'newest' }).map((n) => n.post.uri),
    ['r-2', 'r-3', 'r-1'],
  );

  const withReplies = filterReplyTree(nodes, { filter: 'with-replies' });
  assert.deepEqual(
    withReplies.nodes.map((n) => n.post.uri),
    ['r-1', 'r-3'],
  );

  const withoutReplies = filterReplyTree(nodes, { filter: 'without-replies' });
  assert.deepEqual(
    withoutReplies.nodes.map((n) => n.post.uri),
    ['r-2'],
  );

  // Loaded child counts as having replies even if post.counts.replies was 0
  assert.equal(matchesReplyFilter(makePost({ counts: { replies: 0 } }), 'with-replies', 1), true);
  assert.equal(matchesReplyFilter(makePost({ counts: { replies: 0 } }), 'without-replies', 1), false);
});
