import { formatCount, formatTimestamp, parseFacetSegments } from './parser.js';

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

function renderReplyList(nodes) {
  const ul = h('ul', 'reply-tree');
  for (const node of nodes) {
    const li = h('li', 'reply-item');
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
    foot.append(h('span', '', `${formatCount(lk)} ${lk === 1 ? 'like' : 'likes'}`), link);

    li.append(head, body, foot);
    if (node.children?.length) li.appendChild(renderReplyList(node.children));
    if (node.moreReplies > 0) {
      const p = h('p', 'reply-more-note');
      const a = h('a', '', `${formatCount(node.moreReplies)} more ${node.moreReplies === 1 ? 'reply' : 'replies'} on Bluesky`);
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
    this.ledgerList = document.getElementById('ledger-list');
    this.ledgerEmpty = document.getElementById('ledger-empty');
    this.inspectorPanel = document.getElementById('inspector-panel');
    this.inspectorBody = document.getElementById('inspector-body');
    this.inspectorRankBadge = document.getElementById('inspector-rank-badge');
    this.inspectorPrevBtn = document.getElementById('inspector-prev-btn');
    this.inspectorNextBtn = document.getElementById('inspector-next-btn');
    this.mobileBackdrop = document.getElementById('mobile-sheet-backdrop');
    this.rowEls = [];
  }

  renderLedger(threadState) {
    this.ledgerList.textContent = '';
    this.rowEls = [];

    if (!threadState) {
      this.ledgerCount.textContent = '';
      this.ledgerNotice.hidden = true;
      this.ledgerEmpty.hidden = false;
      this.ledgerEmpty.textContent =
        'Paste a Bluesky post URL above or open the example to list its quote orbits from innermost to outermost.';
      return;
    }

    const { quotes, meta } = threadState;
    const n = quotes.length;
    this.ledgerCount.textContent =
      n === 0 ? '0 quotes' : `${formatCount(n)} ${n === 1 ? 'quote' : 'quotes'}, ascending`;

    const notes = [];
    if (meta.sampled) {
      notes.push(`${formatCount(meta.visualisedQuotes)} of ${formatCount(meta.totalQuotesReported)} quotes, sampled evenly across engagement.`);
    } else if (meta.hitFetchCap && meta.totalQuotesReported > meta.fetchedQuotes) {
      notes.push(`Showing ${formatCount(meta.visualisedQuotes)} quotes from the first ${formatCount(meta.fetchedQuotes)} fetched.`);
    }
    if (meta.unavailableQuotes > 0) {
      notes.push(`${formatCount(meta.unavailableQuotes)} ${meta.unavailableQuotes === 1 ? 'quote' : 'quotes'} unavailable (deleted or blocked).`);
    }
    this.ledgerNotice.textContent = notes.join(' ');
    this.ledgerNotice.hidden = notes.length === 0;

    if (n === 0) {
      this.ledgerEmpty.hidden = false;
      this.ledgerEmpty.textContent =
        'This post has no public quote posts yet. Direct replies still appear around the centre.';
      return;
    }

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
      stats.append(
        h('span', 'ledger-score', formatCount(q.post.score)),
        h('span', rc === 0 ? 'ledger-replies is-zero' : 'ledger-replies', rc === 0 ? '0 replies' : `${formatCount(rc)} ${rc === 1 ? 'reply' : 'replies'}`),
      );

      btn.append(h('span', 'ledger-rank', String(q.rank).padStart(2, '0')), av, main, stats);
      btn.addEventListener('pointerenter', () => this.callbacks.onHoverRow(idx));
      btn.addEventListener('pointerleave', () => this.callbacks.onHoverRow(-1));
      btn.addEventListener('click', () => this.callbacks.onSelectRow(idx));

      li.appendChild(btn);
      this.ledgerList.appendChild(li);
      this.rowEls.push(btn);
    });
  }

  setHighlightedRow(index) {
    this.rowEls.forEach((row, i) => row.classList.toggle('is-highlighted', i === index));
  }

  setSelectedRow(index) {
    this.rowEls.forEach((row, i) => row.classList.toggle('is-selected', i === index));
    if (index >= 0 && this.rowEls[index]) this.rowEls[index].scrollIntoView({ block: 'nearest' });
  }

  openInspector({ mode, post, replyTree, rank = null, totalQuotes = 0, rootUri = '', repliesLoading = false, repliesError = false }) {
    this.inspectorPanel.hidden = false;
    this.mobileBackdrop.hidden = false;

    const isQuote = mode === 'quote';
    this.inspectorPrevBtn.hidden = !isQuote;
    this.inspectorNextBtn.hidden = !isQuote;
    this.inspectorRankBadge.hidden = !isQuote;
    if (isQuote && rank !== null) {
      this.inspectorRankBadge.textContent = `Orbit ${rank} of ${totalQuotes}`;
      this.inspectorPrevBtn.disabled = rank <= 1;
      this.inspectorNextBtn.disabled = rank >= totalQuotes;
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
    for (const [val, lbl] of [
      [c.likes, 'Likes'],
      [c.reposts, 'Reposts'],
      [c.replies, 'Replies'],
      [c.quotes, 'Quotes'],
    ]) {
      const cell = h('div', 'breakdown-cell');
      cell.append(h('span', 'breakdown-num', formatCount(val)), h('span', 'breakdown-label', lbl));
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
    const rc = post.counts.replies;
    repSec.appendChild(h('h4', 'replies-heading', rc > 0 ? `Replies (${formatCount(rc)})` : 'Replies'));

    if (repliesLoading) {
      repSec.appendChild(h('p', 'replies-empty', 'Loading reply thread from Bluesky...'));
    } else if (repliesError) {
      repSec.appendChild(h('p', 'replies-empty', 'Replies for this post could not be loaded. Open on Bluesky to read them.'));
    } else if (!replyTree?.replies?.length) {
      repSec.appendChild(h('p', 'replies-empty', mode === 'centre' ? 'No direct replies to this post yet.' : 'No replies to this quote post.'));
    } else {
      repSec.appendChild(renderReplyList(replyTree.replies));
      if (replyTree.moreReplies > 0) {
        const p = h('p', 'reply-more-note');
        const a = h('a', '', `${formatCount(replyTree.moreReplies)} more ${replyTree.moreReplies === 1 ? 'reply' : 'replies'} on Bluesky`);
        a.href = post.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        p.appendChild(a);
        repSec.appendChild(p);
      }
    }

    this.inspectorBody.appendChild(repSec);
    this.inspectorBody.scrollTop = 0;
  }

  closeInspector() {
    this.inspectorPanel.hidden = true;
    this.mobileBackdrop.hidden = true;
  }

  isInspectorOpen() {
    return !this.inspectorPanel.hidden;
  }
}
