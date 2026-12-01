import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCanonicalBskyUrl,
  computeEngagementScore,
  parseBlueskyPostInput,
  parseFacetSegments,
  sampleEvenly,
  sortQuotesAscending,
} from '../js/parser.js';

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

test('sorts quotes ascending by score with earlier indexedAt breaking ties', () => {
  const sorted = sortQuotesAscending([
    { uri: 'c', score: 10, indexedAt: '2026-01-03T00:00:00Z' },
    { uri: 'b', score: 4, indexedAt: '2026-01-02T00:00:00Z' },
    { uri: 'a', score: 4, indexedAt: '2026-01-01T00:00:00Z' },
    { uri: 'd', score: 0, indexedAt: '2026-01-05T00:00:00Z' },
  ]);
  assert.deepEqual(
    sorted.map((x) => x.uri),
    ['d', 'a', 'b', 'c'],
  );
});

test('samples evenly across sorted range while preserving innermost and outermost', () => {
  const items = Array.from({ length: 250 }, (_, i) => ({ score: i }));
  const { items: sampled, sampled: wasSampled } = sampleEvenly(items, 80);
  assert.equal(wasSampled, true);
  assert.equal(sampled.length, 80);
  assert.equal(sampled[0].score, 0);
  assert.equal(sampled[79].score, 249);
  for (let i = 1; i < sampled.length; i += 1) {
    assert.ok(sampled[i].score > sampled[i - 1].score);
  }
});

test('builds canonical bsky.app URL and splits UTF-8 facets safely', () => {
  assert.equal(
    buildCanonicalBskyUrl(
      'at://did:plc:abc/app.bsky.feed.post/xyz',
      'divy.zone',
    ),
    'https://bsky.app/profile/divy.zone/post/xyz',
  );

  const text = 'Hi ☁️ check bsky.app';
  const enc = new TextEncoder();
  const start = enc.encode('Hi ☁️ check ').length;
  const end = enc.encode(text).length;
  const segs = parseFacetSegments(text, [
    {
      index: { byteStart: start, byteEnd: end },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://bsky.app' }],
    },
  ]);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].text, 'Hi ☁️ check ');
  assert.equal(segs[1].type, 'link');
  assert.equal(segs[1].text, 'bsky.app');
});
