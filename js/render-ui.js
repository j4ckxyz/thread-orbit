import {
  INITIAL_CHILDREN_PER_BRANCH,
  INITIAL_DIRECT_REPLIES,
  INITIAL_REPLY_DEPTH,
  findSearchMatchRanges,
  formatCount,
  formatCountWithUnit,
  formatTimestamp,
  parseFacetSegments,
  pluralise,
} from './parser.js';

export function h(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function renderHighlightedText(container, text, query = '') {
  const source = String(text || '');
  if (!source) return;
  const ranges = query ? findSearchMatchRanges(source, query) : [];
  if (!ranges.length) {
    container.appendChild(document.createTextNode(source));
    return;
  }
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) {
      container.appendChild(document.createTextNode(source.slice(cursor, r.start)));
    }
    container.appendChild(h('mark', '', source.slice(r.start, r.end)));
    cursor = r.end;
  }
  if (cursor < source.length) {
    container.appendChild(document.createTextNode(source.slice(cursor)));
  }
}

export function externalLink(href, label) {
  const a = h('a', 'external-link');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.appendChild(document.createTextNode(label));

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M6.5 3.5H3.5v9h9v-3M9.5 3.5h3v3M7.5 8.5l5-5');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.4');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(p);
  a.appendChild(svg);
  return a;
}

export function renderRichText(container, text, facets, query = '') {
  container.textContent = '';
  const segs = parseFacetSegments(text || '', facets);
  if (!segs.length) {
    container.textContent = '(No post text)';
    return;
  }
  for (const seg of segs) {
    if (seg.type === 'link' && seg.href) {
      const a = h('a');
      a.href = seg.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      renderHighlightedText(a, seg.text, query);
      container.appendChild(a);
    } else {
      renderHighlightedText(container, seg.text, query);
    }
  }
}

function renderQuotedRecord(rec) {
  const box = h('div', 'embed-quote-mini');
  box.append(
    h('div', 'embed-quote-author', `${rec.author.displayName} (@${rec.author.handle})`),
    h('p', 'embed-quote-text', rec.text || '(Quoted post)'),
  );
  return box;
}

export function renderEmbed(embed, skipQuotedUri = '') {
  if (!embed) return null;

  if (embed.kind === 'recordWithMedia') {
    const frag = document.createDocumentFragment();
    const m = renderEmbed(embed.media, skipQuotedUri);
    if (m) frag.appendChild(m);
    if (embed.record && embed.record.uri !== skipQuotedUri) {
      frag.appendChild(renderQuotedRecord(embed.record));
    }
    return frag.childNodes.length ? frag : null;
  }

  if (embed.kind === 'images' && embed.images?.length) {
    const grid = h('div', `embed-images count-${Math.min(4, embed.images.length)}`);
    for (const img of embed.images) {
      const a = h('a', 'embed-image-link');
      a.href = img.fullsize || img.thumb;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      const el = h('img');
      el.src = img.thumb || img.fullsize;
      el.alt = img.alt || 'Embedded image';
      el.loading = 'lazy';
      a.appendChild(el);
      grid.appendChild(a);
    }
    return grid;
  }

  if (embed.kind === 'external' && embed.uri) {
    const a = h('a', 'embed-external');
    a.href = embed.uri;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (embed.thumb) {
      const img = h('img', 'embed-external-thumb');
      img.src = embed.thumb;
      img.alt = '';
      img.loading = 'lazy';
      a.appendChild(img);
    }
    const body = h('div', 'embed-external-body');
    try {
      body.appendChild(h('div', 'embed-external-host', new URL(embed.uri).hostname.replace(/^www\./, '')));
    } catch {
      // Ignore malformed URI
    }
    if (embed.title) body.appendChild(h('div', 'embed-external-title', embed.title));
    if (embed.description) body.appendChild(h('div', 'embed-external-desc', embed.description));
    a.appendChild(body);
    return a;
  }

  if (embed.kind === 'video') {
    const wrap = h('div', 'embed-external');
    if (embed.thumbnail) {
      const img = h('img', 'embed-external-thumb');
      img.src = embed.thumbnail;
      img.alt = embed.alt || 'Video thumbnail';
      img.loading = 'lazy';
      wrap.appendChild(img);
    }
    const body = h('div', 'embed-external-body');
    body.appendChild(h('div', 'embed-external-title', 'Video post (open on Bluesky to play)'));
    wrap.appendChild(body);
    return wrap;
  }

  if (embed.kind === 'record' && embed.record && embed.record.uri !== skipQuotedUri) {
    return renderQuotedRecord(embed.record);
  }

  return null;
}

function renderAvatar(author, small = false) {
  const cls = small ? 'post-avatar post-avatar-sm' : 'post-avatar';
  if (author?.avatar) {
    const img = h('img', cls);
    img.src = author.avatar;
    img.alt = '';
    img.loading = 'lazy';
    return img;
  }
  const initial = (author?.displayName || author?.handle || '?').charAt(0).toUpperCase();
  return h('span', `${cls} post-avatar-fallback`, initial);
}

function renderAuthorRow(post, { small = false, query = '', isRootAuthor = false } = {}) {
  const row = h('div', 'post-author-row');
  const idWrap = h('div', 'post-author-id');
  idWrap.appendChild(renderAvatar(post.author, small));

  const names = h('div', 'post-author-names');
  const display = h('span', 'post-display-name');
  renderHighlightedText(display, post.author.displayName, query);
  names.appendChild(display);

  const handle = h('span', 'post-handle');
  renderHighlightedText(handle, `@${post.author.handle}`, query);
  names.appendChild(handle);

  if (isRootAuthor) {
    names.appendChild(h('span', 'post-author-badge', 'Author'));
  }
  idWrap.appendChild(names);

  const right = h('div', 'post-meta-right');
  const timeText = formatTimestamp(post.createdAt);
  if (timeText) {
    const t = h('time', '', timeText);
    t.dateTime = post.createdAt;
    right.appendChild(t);
  }
  right.appendChild(externalLink(post.url, 'Open on Bluesky'));

  row.append(idWrap, right);
  return row;
}

export function renderRootPost(container, root, query = '') {
  container.textContent = '';
  if (!root) return;

  container.appendChild(renderAuthorRow(root, { small: false, query }));

  const prose = h('p', 'root-prose');
  renderRichText(prose, root.text, root.facets, query);
  container.appendChild(prose);

  const embedEl = renderEmbed(root.embed);
  if (embedEl) {
    const wrap = h('div', 'post-embed');
    wrap.appendChild(embedEl);
    container.appendChild(wrap);
  }

  const counts = h('div', 'root-counts');
  const c = root.counts;
  for (const [val, sing, plur] of [
    [c.likes, 'like', 'likes'],
    [c.reposts, 'repost', 'reposts'],
    [c.replies, 'reply', 'replies'],
    [c.quotes, 'quote', 'quotes'],
  ]) {
    const span = h('span');
    const strong = h('strong', '', formatCount(val));
    span.append(strong, ` ${pluralise(val, sing, plur)}`);
    counts.appendChild(span);
  }
  container.appendChild(counts);
}

export function renderSummary(container, summary, { onJumpQuote }) {
  container.textContent = '';
  if (!summary) return;

  const facts = h('ul', 'summary-facts');

  const directLi = h('li');
  directLi.append(
    h('strong', '', formatCount(summary.directReported)),
    ` direct ${pluralise(summary.directReported, 'reply', 'replies')}`,
  );
  if (summary.nestedLoaded > 0) {
    directLi.append(` (${formatCount(summary.nestedLoaded)} nested)`);
  }
  facts.appendChild(directLi);

  const quoteLi = h('li');
  quoteLi.append(
    h('strong', '', formatCount(summary.quoteCount)),
    ` ${pluralise(summary.quoteCount, 'quote post', 'quote posts')}`,
  );
  facts.appendChild(quoteLi);

  const qRepLi = h('li');
  qRepLi.append(
    h('strong', '', formatCount(summary.quoteRepliesTotal)),
    ` ${pluralise(summary.quoteRepliesTotal, 'reply', 'replies')} in quote threads`,
  );
  facts.appendChild(qRepLi);

  const authorsLi = h('li');
  authorsLi.append(
    h('strong', '', formatCount(summary.uniqueAuthors)),
    ` unique ${pluralise(summary.uniqueAuthors, 'author', 'authors')} in loaded posts`,
  );
  facts.appendChild(authorsLi);

  container.appendChild(facts);

  // 6px direct-vs-quote split bar with text labels and counts on both sides
  const split = h('div', 'summary-split');
  const labels = h('div', 'summary-split-labels');

  const leftSide = h('span', 'split-side');
  leftSide.append(
    h('span', 'split-swatch split-swatch-direct'),
    'Direct replies ',
    h('strong', '', formatCount(summary.directReported)),
  );

  const rightSide = h('span', 'split-side');
  rightSide.append(
    h('span', 'split-swatch split-swatch-quote'),
    'Quote posts ',
    h('strong', '', formatCount(summary.quoteCount)),
  );

  labels.append(leftSide, rightSide);
  split.appendChild(labels);

  const bar = h('div', 'summary-bar');
  bar.setAttribute('role', 'img');
  bar.setAttribute(
    'aria-label',
    `Discussion balance: ${formatCountWithUnit(summary.directReported, 'direct reply', 'direct replies')} and ${formatCountWithUnit(summary.quoteCount, 'quote post', 'quote posts')}`,
  );

  const total = summary.directReported + summary.quoteCount;
  if (total > 0) {
    if (summary.directReported > 0) {
      const segD = h('div', 'summary-bar-direct');
      segD.style.flex = String(summary.directReported);
      bar.appendChild(segD);
    }
    if (summary.quoteCount > 0) {
      const segQ = h('div', 'summary-bar-quote');
      segQ.style.flex = String(summary.quoteCount);
      bar.appendChild(segQ);
    }
  }
  split.appendChild(bar);
  container.appendChild(split);

  // Jump anchors for most engaged & most replied quote
  if (summary.mostEngagedQuote || summary.mostRepliedQuote) {
    const anchors = h('div', 'summary-anchors');

    if (summary.mostEngagedQuote) {
      const q = summary.mostEngagedQuote;
      const item = h('span');
      item.append('Most engaged quote: ');
      const btn = h(
        'button',
        'summary-anchor-btn',
        `@${q.post.author.handle} (score ${formatCount(q.post.score)})`,
      );
      btn.type = 'button';
      btn.addEventListener('click', () => onJumpQuote?.(q.post.uri));
      item.appendChild(btn);
      anchors.appendChild(item);
    }

    if (summary.mostRepliedQuote) {
      const q = summary.mostRepliedQuote;
      const item = h('span');
      item.append('Most replied quote: ');
      const btn = h(
        'button',
        'summary-anchor-btn',
        `@${q.post.author.handle} (${formatCountWithUnit(q.post.counts.replies, 'reply', 'replies')})`,
      );
      btn.type = 'button';
      btn.addEventListener('click', () => onJumpQuote?.(q.post.uri));
      item.appendChild(btn);
      anchors.appendChild(item);
    }

    container.appendChild(anchors);
  }

  const notes = [];
  if (summary.hitFetchCap && summary.quoteReported > summary.quoteCount) {
    notes.push(
      `Showing the first ${formatCount(summary.quoteCount)} of ${formatCount(summary.quoteReported)} reported quote posts.`,
    );
  }
  if (summary.unavailableQuotes > 0) {
    notes.push(
      `${formatCountWithUnit(summary.unavailableQuotes, 'quote post', 'quote posts')} unavailable (deleted or blocked).`,
    );
  }
  if (notes.length) {
    container.appendChild(h('p', 'summary-note', notes.join(' ')));
  }
}

export function renderContentsRail({
  summary,
  railRepliesCount,
  railQuotesCount,
  railNotable,
  railNotableList,
  mobileRepliesCount,
  mobileQuotesCount,
  onJumpQuote,
}) {
  if (!summary) return;
  railRepliesCount.textContent = formatCount(summary.directReported);
  railQuotesCount.textContent = formatCount(summary.quoteCount);
  mobileRepliesCount.textContent = `(${formatCount(summary.directReported)})`;
  mobileQuotesCount.textContent = `(${formatCount(summary.quoteCount)})`;

  railNotableList.textContent = '';
  if (!summary.notableQuotes.length) {
    railNotable.hidden = true;
    return;
  }

  railNotable.hidden = false;
  for (const q of summary.notableQuotes) {
    const li = h('li');
    const btn = h('button', 'rail-notable-btn');
    btn.type = 'button';
    const metaParts = [];
    if (q.post.counts.replies > 0) {
      metaParts.push(formatCountWithUnit(q.post.counts.replies, 'reply', 'replies'));
    }
    metaParts.push(`score ${formatCount(q.post.score)}`);
    btn.append(
      h('span', 'rail-notable-handle', `@${q.post.author.handle}`),
      h('span', 'rail-notable-meta', metaParts.join(', ')),
    );
    btn.addEventListener('click', () => onJumpQuote?.(q.post.uri));
    li.appendChild(btn);
    railNotableList.appendChild(li);
  }
}

function countSubtreeNodes(nodes) {
  let total = 0;
  for (const n of nodes || []) {
    total += 1 + countSubtreeNodes(n.children);
  }
  return total;
}

export function renderReplyTree(
  nodes,
  {
    parentHandle = '',
    depth = 1,
    query = '',
    rootAuthorDid = '',
    isQuoteWell = false,
    collapsedBranches = new Set(),
    expandedBranches = new Set(),
    expandedSiblings = new Set(),
    topLevelCollapsedStartIndex = INITIAL_DIRECT_REPLIES,
    onToggleBranch,
    onExpandSiblings,
  } = {},
) {
  const isCapped = depth >= 5;
  const listClass =
    depth === 1
      ? 'reply-list'
      : isCapped
        ? 'reply-list reply-list-nested is-depth-capped'
        : 'reply-list reply-list-nested';
  const ul = h('ul', listClass);

  nodes.forEach((node, idx) => {
    const itemDepth = node.depth || depth;
    const li = h('li', 'reply-item');
    li.setAttribute('data-depth', String(itemDepth));

    const card = h('article', depth === 1 && !isQuoteWell ? 'reply-card' : 'reply-node');
    if (depth === 1 && !isQuoteWell) {
      card.tabIndex = -1;
      card.setAttribute('data-kb-item', 'reply');
      card.setAttribute('data-post-url', node.post.url);
      card.setAttribute('data-reply-uri', node.post.uri);
    }

    if (itemDepth >= 5 && parentHandle) {
      card.appendChild(h('div', 'reply-context', `Replying to @${parentHandle}`));
    }

    const isRootAuthor = Boolean(rootAuthorDid && node.post.author.did === rootAuthorDid);
    card.appendChild(renderAuthorRow(node.post, { small: true, query, isRootAuthor }));

    const prose = h('p', 'post-prose');
    renderRichText(prose, node.post.text, node.post.facets, query);
    card.appendChild(prose);

    const embedEl = renderEmbed(node.post.embed);
    if (embedEl) {
      const wrap = h('div', 'post-embed');
      wrap.appendChild(embedEl);
      card.appendChild(wrap);
    }

    const foot = h('div', 'post-foot');
    const c = node.post.counts;
    foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.likes, 'like')));
    if (c.reposts > 0) foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.reposts, 'repost')));
    if (c.replies > 0) foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.replies, 'reply', 'replies')));

    const children = node.children || [];
    const descendantTotal = countSubtreeNodes(children);
    let branchExpanded = false;

    if (children.length > 0) {
      if (query && node.hasMatchingDescendant) {
        branchExpanded = true;
      } else if (collapsedBranches.has(node.post.uri)) {
        branchExpanded = false;
      } else if (expandedBranches.has(node.post.uri)) {
        branchExpanded = true;
      } else if (isQuoteWell) {
        branchExpanded = itemDepth < INITIAL_REPLY_DEPTH;
      } else {
        const startsCollapsedTopLevel = depth === 1 && idx >= topLevelCollapsedStartIndex;
        branchExpanded = !startsCollapsedTopLevel && itemDepth < INITIAL_REPLY_DEPTH;
      }

      const toggleBtn = h(
        'button',
        'disclosure-btn',
        branchExpanded
          ? `Hide ${formatCountWithUnit(descendantTotal, 'reply', 'replies')}`
          : `Show ${formatCountWithUnit(descendantTotal, 'reply', 'replies')}`,
      );
      toggleBtn.type = 'button';
      toggleBtn.setAttribute('aria-expanded', String(branchExpanded));
      toggleBtn.setAttribute(
        'aria-label',
        `${branchExpanded ? 'Hide' : 'Show'} ${formatCountWithUnit(descendantTotal, 'reply', 'replies')} to @${node.post.author.handle}`,
      );
      toggleBtn.setAttribute('data-branch-toggle', node.post.uri);
      toggleBtn.addEventListener('click', () => onToggleBranch?.(node.post.uri, !branchExpanded));
      foot.appendChild(toggleBtn);
    }

    card.appendChild(foot);
    li.appendChild(card);

    if (children.length > 0 && branchExpanded) {
      const showAllChildren = Boolean(query) || expandedSiblings.has(node.post.uri);
      const visibleChildren = showAllChildren ? children : children.slice(0, INITIAL_CHILDREN_PER_BRANCH);
      const hiddenSiblingCount = children.length - visibleChildren.length;

      li.appendChild(
        renderReplyTree(visibleChildren, {
          parentHandle: node.post.author.handle,
          depth: itemDepth + 1,
          query,
          rootAuthorDid,
          isQuoteWell,
          collapsedBranches,
          expandedBranches,
          expandedSiblings,
          topLevelCollapsedStartIndex: Infinity,
          onToggleBranch,
          onExpandSiblings,
        }),
      );

      if (hiddenSiblingCount > 0) {
        const moreBtn = h(
          'button',
          'disclosure-btn reply-more-btn',
          `Show ${formatCount(hiddenSiblingCount)} more ${pluralise(hiddenSiblingCount, 'reply', 'replies')}`,
        );
        moreBtn.type = 'button';
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.setAttribute(
          'aria-label',
          `Show ${formatCount(hiddenSiblingCount)} more ${pluralise(hiddenSiblingCount, 'reply', 'replies')} to @${node.post.author.handle}`,
        );
        moreBtn.addEventListener('click', () => onExpandSiblings?.(node.post.uri));
        li.appendChild(moreBtn);
      }
    }

    if (node.moreReplies > 0 && (!children.length || branchExpanded)) {
      const p = h('p', 'reply-more-note');
      const a = h(
        'a',
        '',
        `${formatCount(node.moreReplies)} more ${pluralise(node.moreReplies, 'reply', 'replies')} on Bluesky`,
      );
      a.href = node.post.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      p.appendChild(a);
      li.appendChild(p);
    }

    ul.appendChild(li);
  });

  return ul;
}

export function renderQuoteRepliesWell(
  well,
  quote,
  {
    replyTree,
    isLoading = false,
    query = '',
    rootAuthorDid = '',
    collapsedBranches,
    expandedBranches,
    expandedSiblings,
    onToggleBranch,
    onExpandSiblings,
    onHideTop,
    onHideBottom,
    onRetry,
  },
) {
  well.textContent = '';

  const head = h('div', 'quote-replies-header');
  const replyTotal = replyTree?.loadedCount || quote.post.counts.replies || 0;
  head.appendChild(
    h(
      'span',
      '',
      isLoading
        ? `Loading replies to @${quote.post.author.handle}…`
        : `${formatCountWithUnit(replyTotal, 'reply', 'replies')} to @${quote.post.author.handle}`,
    ),
  );
  const topHide = h('button', 'text-action-btn', 'Hide replies');
  topHide.type = 'button';
  topHide.setAttribute('aria-expanded', 'true');
  topHide.setAttribute('aria-label', `Hide replies to @${quote.post.author.handle}`);
  topHide.addEventListener('click', () => onHideTop?.());
  head.appendChild(topHide);
  well.appendChild(head);

  if (isLoading) {
    well.appendChild(h('p', 'quote-replies-note', 'Fetching replies from Bluesky…'));
    return;
  }

  if (quote.repliesError) {
    const errP = h('p', 'quote-replies-note', 'Could not load replies for this quote post.');
    well.appendChild(errP);
    const actions = h('div', 'quote-replies-footer');
    const retryBtn = h('button', 'text-action-btn', 'Retry');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => onRetry?.());
    actions.append(retryBtn, externalLink(quote.post.url, 'Open on Bluesky'));
    well.appendChild(actions);
    return;
  }

  const replies = replyTree?.replies || [];
  if (!replies.length) {
    const p = h(
      'p',
      'quote-replies-note',
      query
        ? 'No matching replies in this quote thread.'
        : 'Replies to this quote are unavailable, deleted, or blocked on Bluesky.',
    );
    well.appendChild(p);
  } else {
    well.appendChild(
      renderReplyTree(replies, {
        parentHandle: quote.post.author.handle,
        depth: 1,
        query,
        rootAuthorDid,
        isQuoteWell: true,
        collapsedBranches,
        expandedBranches,
        expandedSiblings,
        onToggleBranch,
        onExpandSiblings,
      }),
    );

    if (replyTree?.moreReplies > 0) {
      const p = h('p', 'reply-more-note');
      const a = h(
        'a',
        '',
        `${formatCount(replyTree.moreReplies)} more ${pluralise(replyTree.moreReplies, 'reply', 'replies')} on Bluesky`,
      );
      a.href = quote.post.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      p.appendChild(a);
      well.appendChild(p);
    }
  }

  const foot = h('div', 'quote-replies-footer');
  const bottomHide = h('button', 'text-action-btn', 'Hide replies');
  bottomHide.type = 'button';
  bottomHide.setAttribute('aria-expanded', 'true');
  bottomHide.setAttribute('aria-label', `Hide replies to @${quote.post.author.handle} and return to quote`);
  bottomHide.addEventListener('click', () => onHideBottom?.());
  foot.append(bottomHide, externalLink(quote.post.url, 'Open quote on Bluesky'));
  well.appendChild(foot);
}

export function createQuoteEntryElement(
  item,
  {
    rank,
    rootUri,
    rootAuthorDid,
    query = '',
    isExpanded = false,
    isLoading = false,
    collapsedBranches,
    expandedBranches,
    expandedSiblings,
    onToggleQuoteReplies,
    onRetryQuoteReplies,
    onToggleBranch,
    onExpandSiblings,
  },
) {
  const { quote, matchingReplyTree } = item;
  const post = quote.post;
  const wellId = `quote-replies-${rank}`;

  const li = h('li', 'quote-entry');
  li.tabIndex = -1;
  li.setAttribute('data-kb-item', 'quote');
  li.setAttribute('data-quote-uri', post.uri);
  li.setAttribute('data-post-url', post.url);

  li.appendChild(h('div', 'quote-rank', String(rank)));

  const main = h('div', 'quote-main');
  main.appendChild(renderAuthorRow(post, { small: true, query }));

  const prose = h('p', 'post-prose');
  renderRichText(prose, post.text, post.facets, query);
  main.appendChild(prose);

  const embedEl = renderEmbed(post.embed, rootUri);
  if (embedEl) {
    const wrap = h('div', 'post-embed');
    wrap.appendChild(embedEl);
    main.appendChild(wrap);
  }

  const foot = h('div', 'post-foot');
  const c = post.counts;
  foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.likes, 'like')));
  if (c.reposts > 0) foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.reposts, 'repost')));
  if (c.replies > 0) foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.replies, 'reply', 'replies')));
  if (c.quotes > 0) foot.appendChild(h('span', 'post-stat', formatCountWithUnit(c.quotes, 'quote')));
  foot.appendChild(h('span', 'post-stat', `Score ${formatCount(post.score)}`));

  let toggleBtn = null;
  if (c.replies > 0) {
    toggleBtn = h('button', 'disclosure-btn');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-controls', wellId);
    toggleBtn.setAttribute('data-quote-toggle', post.uri);
    updateQuoteToggleButton(toggleBtn, post, { isExpanded, isLoading });
    toggleBtn.addEventListener('click', () => onToggleQuoteReplies?.(quote));
    foot.appendChild(toggleBtn);
  }

  main.appendChild(foot);

  const well = h('div', 'quote-replies-well');
  well.id = wellId;
  well.hidden = !isExpanded && !isLoading;
  if (isExpanded || isLoading) {
    renderQuoteRepliesWell(well, quote, {
      replyTree: query ? matchingReplyTree : quote.replyTree,
      isLoading,
      query,
      rootAuthorDid,
      collapsedBranches,
      expandedBranches,
      expandedSiblings,
      onToggleBranch,
      onExpandSiblings,
      onHideTop: () => onToggleQuoteReplies?.(quote, { forceCollapse: true, scrollBack: false }),
      onHideBottom: () => onToggleQuoteReplies?.(quote, { forceCollapse: true, scrollBack: true }),
      onRetry: () => onRetryQuoteReplies?.(quote),
    });
  }
  main.appendChild(well);

  li.appendChild(main);
  return { li, well, toggleBtn };
}

export function updateQuoteToggleButton(btn, post, { isExpanded, isLoading }) {
  if (!btn) return;
  const rc = post.counts.replies;
  const labelUnit = formatCountWithUnit(rc, 'reply', 'replies');
  btn.disabled = Boolean(isLoading);
  btn.setAttribute('aria-expanded', String(Boolean(isExpanded)));
  if (isLoading) {
    btn.textContent = `Loading ${labelUnit}…`;
    btn.setAttribute('aria-label', `Loading ${labelUnit} to @${post.author.handle}`);
  } else if (isExpanded) {
    btn.textContent = `Hide ${labelUnit}`;
    btn.setAttribute('aria-label', `Hide ${labelUnit} to @${post.author.handle}`);
  } else {
    btn.textContent = `Read ${labelUnit}`;
    btn.setAttribute('aria-label', `Read ${labelUnit} to @${post.author.handle}`);
  }
}
