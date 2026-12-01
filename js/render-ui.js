import {
  formatCount,
  formatCountWithUnit,
  formatRepliesHeading,
  formatTimestamp,
  parseFacetSegments,
  pluralise,
} from './parser.js';

function h(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function externalLink(href, label) {
  const a = h('a', 'external-link');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.appendChild(document.createTextNode(label));

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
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

function renderRichText(container, text, facets) {
  container.textContent = '';
  const segs = parseFacetSegments(text || '', facets);
  if (!segs.length) {
    container.textContent = '(No post text)';
    return;
  }
  for (const seg of segs) {
    if (seg.type === 'link' && seg.href) {
      const a = h('a', '', seg.text);
      a.href = seg.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      container.appendChild(a);
    } else {
      container.appendChild(document.createTextNode(seg.text));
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

function renderEmbed(embed, skipQuotedUri = '') {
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

function renderReplyList(nodes, parentHandle = '', depth = 1) {
  const ul = h('ul', depth > 1 ? 'reply-tree reply-tree-nested' : 'reply-tree');
  for (const node of nodes) {
    const itemDepth = node.depth || depth;
    const li = h('li', 'reply-item');
    li.setAttribute('data-depth', String(itemDepth));

    if (itemDepth > 1 && parentHandle) {
      li.appendChild(h('div', 'reply-context', `Replying to @${parentHandle}`));
    }

    const head = h('div', 'reply-head');
    if (node.post.author.avatar) {
      const av = h('img', 'reply-avatar');
      av.src = node.post.author.avatar;
      av.alt = '';
      av.loading = 'lazy';
      head.appendChild(av);
    }
    head.append(
      h('span', 'reply-handle', `@${node.post.author.handle}`),
      h('span', 'reply-time', formatTimestamp(node.post.createdAt)),
    );

    const body = h('p', 'reply-text');
    renderRichText(body, node.post.text, node.post.facets);

    const foot = h('div', 'reply-foot');
    const lk = node.post.counts.likes;
    const link = h('a', '', 'Open on Bluesky');
    link.href = node.post.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    foot.append(h('span', '', formatCountWithUnit(lk, 'like')), link);

    li.append(head, body, foot);
    if (node.children?.length) {
      li.appendChild(renderReplyList(node.children, node.post.author.handle, itemDepth + 1));
    }
    if (node.moreReplies > 0) {
      const p = h('p', 'reply-more-note');
      const a = h('a', '', `${formatCount(node.moreReplies)} more ${pluralise(node.moreReplies, 'reply', 'replies')} on Bluesky`);
      a.href = node.post.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      p.appendChild(a);
      li.appendChild(p);
    }
    ul.appendChild(li);
  }
  return ul;
}

export class OrbitUiRenderer {
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.ledgerCount = document.getElementById('ledger-count');
    this.ledgerNotice = document.getElementById('ledger-notice');
    this.ledgerTopBtn = document.getElementById('ledger-top-btn');
    this.ledgerTopHandle = document.getElementById('ledger-top-handle');
    this.ledgerTopScore = document.getElementById('ledger-top-score');
    this.ledgerColHead = document.getElementById('ledger-col-head');
    this.ledgerScrollShell = document.getElementById('ledger-scroll-shell');
    this.ledgerListWrap = document.getElementById('ledger-list-wrap');
    this.ledgerList = document.getElementById('ledger-list');
    this.ledgerEmpty = document.getElementById('ledger-empty');

    this.mobileSummary = document.getElementById('mobile-thread-summary');
    this.mobileRepliesBtn = document.getElementById('mobile-replies-btn');
    this.mobileRepliesCount = document.getElementById('mobile-replies-count');
    this.mobileRepliesSub = document.getElementById('mobile-replies-sub');
    this.mobileQuotesLink = document.getElementById('mobile-quotes-link');
    this.mobileQuotesCount = document.getElementById('mobile-quotes-count');

    this.inspectorPanel = document.getElementById('inspector-panel');
    this.inspectorSelectionBar = document.getElementById('inspector-selection-bar');
    this.inspectorBodyWrap = document.getElementById('inspector-body-wrap');
    this.inspectorBody = document.getElementById('inspector-body');
    this.inspectorRankBadge = document.getElementById('inspector-rank-badge');
    this.inspectorPrevBtn = document.getElementById('inspector-prev-btn');
    this.inspectorNextBtn = document.getElementById('inspector-next-btn');
    this.mobileBackdrop = document.getElementById('mobile-sheet-backdrop');
    this.rowEls = [];

    this._bindStaticEvents();
  }

  _bindStaticEvents() {
    this.ledgerTopBtn?.addEventListener('click', () => {
      this.callbacks.onSelectTopQuote?.();
    });
    this.mobileRepliesBtn?.addEventListener('click', () => {
      this.callbacks.onSelectCentre?.();
    });
    this.mobileQuotesLink?.addEventListener('click', (e) => {
      const target = document.getElementById('ledger-panel');
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    this.ledgerListWrap?.addEventListener('scroll', () => {
      this._syncScrollCue(this.ledgerListWrap, this.ledgerScrollShell);
    }, { passive: true });
    this.inspectorBody?.addEventListener('scroll', () => {
      this._syncScrollCue(this.inspectorBody, this.inspectorBodyWrap);
    }, { passive: true });
  }

  _syncScrollCue(scroller, shell) {
    if (!scroller || !shell) return;
    const style = window.getComputedStyle(scroller);
    const canScroll = style.overflowY === 'auto' || style.overflowY === 'scroll';
    const hasMore = canScroll && scroller.scrollHeight > scroller.clientHeight + 4 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 6;
    shell.classList.toggle('has-more-below', hasMore);
  }

  updateScrollCues() {
    this._syncScrollCue(this.ledgerListWrap, this.ledgerScrollShell);
    this._syncScrollCue(this.inspectorBody, this.inspectorBodyWrap);
  }

  renderLedger(threadState) {
    this.ledgerList.textContent = '';
    this.rowEls = [];

    if (!threadState) {
      this.ledgerCount.textContent = '';
      this.ledgerNotice.hidden = true;
      this.ledgerTopBtn.hidden = true;
      this.ledgerColHead.hidden = true;
      if (this.mobileSummary) this.mobileSummary.hidden = true;
      this.ledgerEmpty.hidden = false;
      this.ledgerEmpty.textContent =
        'Paste a Bluesky post URL above or open the example to list its quote orbits from innermost to outermost.';
      this.updateScrollCues();
      return;
    }

    const { quotes, meta, root } = threadState;
    const n = quotes.length;
    const directReplies = root?.counts?.replies || 0;

    if (this.mobileSummary) {
      this.mobileSummary.hidden = false;
      this.mobileRepliesCount.textContent = `${formatCount(directReplies)} direct ${pluralise(directReplies, 'reply', 'replies')}`;
      this.mobileRepliesSub.textContent = directReplies > 0 ? 'Read reply tree' : 'Inspect original post';
      this.mobileQuotesCount.textContent = formatCountWithUnit(n, 'quote');
    }

    this.ledgerCount.textContent =
      n === 0 ? '0 quotes' : `${formatCountWithUnit(n, 'quote')}, ascending`;

    const notes = [];
    if (meta.sampled) {
      notes.push(`${formatCount(meta.visualisedQuotes)} of ${formatCount(meta.totalQuotesReported)} quotes, sampled evenly across engagement.`);
    } else if (meta.hitFetchCap && meta.totalQuotesReported > meta.fetchedQuotes) {
      notes.push(`Showing ${formatCount(meta.visualisedQuotes)} quotes from the first ${formatCount(meta.fetchedQuotes)} fetched.`);
    }
    if (meta.unavailableQuotes > 0) {
      notes.push(`${formatCountWithUnit(meta.unavailableQuotes, 'quote')} unavailable (deleted or blocked).`);
    }
    this.ledgerNotice.textContent = notes.join(' ');
    this.ledgerNotice.hidden = notes.length === 0;

    if (n === 0) {
      this.ledgerTopBtn.hidden = true;
      this.ledgerColHead.hidden = true;
      this.ledgerEmpty.hidden = false;
      this.ledgerEmpty.textContent =
        'This post has no public quote posts yet. Direct replies still appear around the centre.';
      this.updateScrollCues();
      return;
    }

    const topQuote = quotes[n - 1];
    this.ledgerTopBtn.hidden = false;
    this.ledgerTopHandle.textContent = `@${topQuote.post.author.handle}`;
    this.ledgerTopScore.textContent = `Score ${formatCount(topQuote.post.score)}`;
    this.ledgerTopBtn.setAttribute(
      'aria-label',
      `Jump to most engaged quote: @${topQuote.post.author.handle}, engagement score ${formatCount(topQuote.post.score)}`,
    );
    this.ledgerColHead.hidden = false;

    this.ledgerEmpty.hidden = true;
    const maxScore = Math.max(1, ...quotes.map((q) => q.post.score));

    quotes.forEach((q, idx) => {
      const li = h('li');
      const btn = h('button', 'ledger-row');
      btn.type = 'button';
      btn.setAttribute('data-quote-index', String(idx));
      btn.setAttribute('data-score', String(q.post.score));

      let av;
      if (q.post.author.avatar) {
        av = h('img', 'ledger-avatar');
        av.src = q.post.author.avatar;
        av.alt = '';
        av.loading = 'lazy';
      } else {
        av = h('span', 'ledger-avatar-fallback', (q.post.author.handle || '?').charAt(0).toUpperCase());
      }

      const main = h('span', 'ledger-main');
      const track = h('span', 'ledger-bar-track');
      const fill = h('span', 'ledger-bar-fill');
      const pct = q.post.score === 0 ? 2 : Math.max(6, Math.round((Math.sqrt(q.post.score) / Math.sqrt(maxScore)) * 100));
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      main.append(
        h('span', 'ledger-handle', `@${q.post.author.handle}`),
        h('span', 'ledger-excerpt', q.post.text.replace(/\s+/g, ' ').trim() || '(Media or link post)'),
        track,
      );

      const stats = h('span', 'ledger-stats');
      const rc = q.post.counts.replies;
      const scoreEl = h('span', 'ledger-score', formatCount(q.post.score));
      scoreEl.title = `Engagement score: ${formatCount(q.post.score)}`;
      stats.append(
        scoreEl,
        h('span', rc === 0 ? 'ledger-replies is-zero' : 'ledger-replies', formatCountWithUnit(rc, 'reply', 'replies')),
      );

      btn.append(h('span', 'ledger-rank', String(q.rank).padStart(2, '0')), av, main, stats);
      btn.addEventListener('pointerenter', () => this.callbacks.onHoverRow(idx));
      btn.addEventListener('pointerleave', () => this.callbacks.onHoverRow(-1));
      btn.addEventListener('click', () => this.callbacks.onSelectRow(idx));

      li.appendChild(btn);
      this.ledgerList.appendChild(li);
      this.rowEls.push(btn);
    });

    this.updateScrollCues();
    requestAnimationFrame(() => this.updateScrollCues());
  }

  setHighlightedRow(index) {
    this.rowEls.forEach((row, i) => row.classList.toggle('is-highlighted', i === index));
  }

  setSelectedRow(index) {
    this.rowEls.forEach((row, i) => row.classList.toggle('is-selected', i === index));
    if (index >= 0 && this.rowEls[index]) {
      this.rowEls[index].scrollIntoView({ block: 'nearest' });
      requestAnimationFrame(() => this.updateScrollCues());
    }
  }

  openInspector({ mode, post, replyTree, rank = null, totalQuotes = 0, rootUri = '', repliesLoading = false, repliesError = false }) {
    this.inspectorPanel.hidden = false;
    this.mobileBackdrop.hidden = false;

    const isQuote = mode === 'quote';
    this.inspectorPrevBtn.hidden = !isQuote;
    this.inspectorNextBtn.hidden = !isQuote;
    this.inspectorSelectionBar.hidden = false;
    this.inspectorSelectionBar.setAttribute('data-mode', mode);

    if (isQuote && rank !== null) {
      const label = `Orbit ${rank} of ${totalQuotes} · @${post.author.handle}`;
      this.inspectorRankBadge.textContent = label;
      this.inspectorRankBadge.title = label;
      this.inspectorPrevBtn.disabled = rank <= 1;
      this.inspectorNextBtn.disabled = rank >= totalQuotes;
    } else if (mode === 'centre') {
      const label = `Centre post · @${post.author.handle}`;
      this.inspectorRankBadge.textContent = label;
      this.inspectorRankBadge.title = label;
    } else {
      const label = `Direct reply · @${post.author.handle}`;
      this.inspectorRankBadge.textContent = label;
      this.inspectorRankBadge.title = label;
    }

    this.inspectorBody.textContent = '';

    const authorWrap = h('div', 'insp-author');
    if (post.author.avatar) {
      const av = h('img', 'insp-avatar');
      av.src = post.author.avatar;
      av.alt = '';
      authorWrap.appendChild(av);
    }
    const authorMeta = h('div', 'insp-author-meta');
    authorMeta.append(h('h3', 'insp-display-name', post.author.displayName), h('p', 'insp-handle', `@${post.author.handle}`));
    authorWrap.appendChild(authorMeta);
    this.inspectorBody.appendChild(authorWrap);

    const textEl = h('p', 'insp-text');
    renderRichText(textEl, post.text, post.facets);
    this.inspectorBody.appendChild(textEl);

    const embedEl = renderEmbed(post.embed, isQuote ? rootUri : '');
    if (embedEl) this.inspectorBody.appendChild(embedEl);

    const metaRow = h('div', 'insp-meta-row');
    const timeEl = h('time', '', formatTimestamp(post.createdAt));
    timeEl.dateTime = post.createdAt;
    metaRow.append(timeEl, externalLink(post.url, 'Open on Bluesky'));
    this.inspectorBody.appendChild(metaRow);

    // Engagement breakdown
    const c = post.counts;
    const box = h('section', 'breakdown-box');
    box.setAttribute('aria-label', 'Engagement score breakdown');
    const head = h('div', 'breakdown-head');
    head.append(h('h4', 'breakdown-title', 'Engagement score'), h('span', 'breakdown-total', formatCount(post.score)));
    const grid = h('div', 'breakdown-grid');
    for (const [val, sing, plur] of [
      [c.likes, 'like', 'likes'],
      [c.reposts, 'repost', 'reposts'],
      [c.replies, 'reply', 'replies'],
      [c.quotes, 'quote', 'quotes'],
    ]) {
      const cell = h('div', 'breakdown-cell');
      cell.append(
        h('span', 'breakdown-num', formatCount(val)),
        ' ',
        h('span', 'breakdown-label', pluralise(val, sing, plur)),
      );
      grid.appendChild(cell);
    }
    box.append(
      head,
      grid,
      h('p', 'breakdown-math', `${formatCount(c.likes)} + 2×${formatCount(c.reposts)} + 3×${formatCount(c.replies)} + 2×${formatCount(c.quotes)} = ${formatCount(post.score)}`),
    );
    this.inspectorBody.appendChild(box);

    // Reply tree
    const repSec = h('section', 'replies-section');
    const headingText = formatRepliesHeading(
      post.counts.replies,
      replyTree?.loadedCount || 0,
      replyTree?.replies?.length || 0,
    );
    repSec.appendChild(h('h4', 'replies-heading', headingText));

    if (repliesLoading) {
      repSec.appendChild(h('p', 'replies-empty', 'Loading reply thread from Bluesky...'));
    } else if (repliesError) {
      repSec.appendChild(h('p', 'replies-empty', 'Replies for this post could not be loaded. Open on Bluesky to read them.'));
    } else if (!replyTree?.replies?.length) {
      repSec.appendChild(h('p', 'replies-empty', mode === 'centre' ? 'No direct replies to this post yet.' : 'No replies to this quote post.'));
    } else {
      repSec.appendChild(renderReplyList(replyTree.replies, post.author.handle, 1));
      if (replyTree.moreReplies > 0) {
        const p = h('p', 'reply-more-note');
        const a = h('a', '', `${formatCount(replyTree.moreReplies)} more ${pluralise(replyTree.moreReplies, 'reply', 'replies')} on Bluesky`);
        a.href = post.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        p.appendChild(a);
        repSec.appendChild(p);
      }
    }

    this.inspectorBody.appendChild(repSec);
    this.inspectorBody.scrollTop = 0;
    this._syncScrollCue(this.inspectorBody, this.inspectorBodyWrap);
    requestAnimationFrame(() => this._syncScrollCue(this.inspectorBody, this.inspectorBodyWrap));
  }

  closeInspector() {
    this.inspectorPanel.hidden = true;
    this.mobileBackdrop.hidden = true;
  }

  isInspectorOpen() {
    return !this.inspectorPanel.hidden;
  }
}
