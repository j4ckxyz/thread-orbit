import { computeOrbitLayout, layoutQuoteMoons } from './layout.js';
import { formatCount } from './parser.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = '') {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  if (text) el.textContent = text;
  return el;
}

function el(tag, className, text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function initialFor(author) {
  return ((author?.displayName || author?.handle || '?').trim().charAt(0) || '?').toUpperCase();
}

function summariseEmbed(embed) {
  if (!embed) return '';
  if (embed.kind === 'images') {
    const n = embed.images.length;
    return n === 1 ? '1 image attached' : `${n} images attached`;
  }
  if (embed.kind === 'external') {
    try {
      const host = new URL(embed.uri).hostname.replace(/^www\./, '');
      return embed.title ? `${host}: ${embed.title}` : host;
    } catch {
      return embed.title || 'External link';
    }
  }
  if (embed.kind === 'video') return 'Video attached';
  if (embed.kind === 'record') {
    return embed.record?.author?.handle ? `Quotes @${embed.record.author.handle}` : 'Quoted post';
  }
  if (embed.kind === 'recordWithMedia') return summariseEmbed(embed.media) || 'Media attached';
  return '';
}

export class OrbitMapRenderer {
  constructor(stageEl, svgNode, tooltipEl, callbacks) {
    this.stage = stageEl;
    this.svg = svgNode;
    this.tooltip = tooltipEl;
    this.callbacks = callbacks;

    this.defs = svgNode.querySelector('#orbit-defs');
    this.viewport = svgNode.querySelector('#orbit-viewport');
    this.layerReticle = svgNode.querySelector('#layer-reticle');
    this.layerRings = svgNode.querySelector('#layer-rings');
    this.layerReplies = svgNode.querySelector('#layer-replies');
    this.layerMoons = svgNode.querySelector('#layer-moons');
    this.layerQuotes = svgNode.querySelector('#layer-quotes');
    this.layerLabels = svgNode.querySelector('#layer-labels');
    this.layerCentre = svgNode.querySelector('#layer-centre');

    this.transform = { x: 0, y: 0, scale: 1 };
    this.minScale = 0.25;
    this.maxScale = 3.5;
    this.layout = null;
    this.hoveredQuoteIndex = -1;
    this.selectedQuoteIndex = -1;
    this.centreSelected = false;

    this.ringEls = [];
    this.quoteNodeEls = [];
    this.moonGroupEls = [];
    this.labelGroupEls = [];
    this.replyNodeEls = [];
    this.replyLinkEls = [];

    this._drag = null;
    this._bindPanZoom();
    this.renderIdleReticle();
  }

  _bindPanZoom() {
    this.svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = this.svg.getBoundingClientRect();
        this.zoomAround(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.14 : 1 / 1.14);
      },
      { passive: false },
    );

    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.quote-node, .reply-node, .centre-card')) return;
      this._drag = {
        id: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        ox: this.transform.x,
        oy: this.transform.y,
      };
      this.svg.setPointerCapture(e.pointerId);
    });

    this.svg.addEventListener('pointermove', (e) => {
      if (!this._drag || e.pointerId !== this._drag.id) return;
      this.transform.x = this._drag.ox + (e.clientX - this._drag.sx);
      this.transform.y = this._drag.oy + (e.clientY - this._drag.sy);
      this._applyTransform();
    });

    const endDrag = (e) => {
      if (this._drag && e.pointerId === this._drag.id) this._drag = null;
    };
    this.svg.addEventListener('pointerup', endDrag);
    this.svg.addEventListener('pointercancel', endDrag);
  }

  _applyTransform() {
    const { x, y, scale } = this.transform;
    this.viewport.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)})`);
  }

  zoomAround(sx, sy, factor) {
    const next = Math.max(this.minScale, Math.min(this.maxScale, this.transform.scale * factor));
    const ratio = next / this.transform.scale;
    this.transform.x = sx - (sx - this.transform.x) * ratio;
    this.transform.y = sy - (sy - this.transform.y) * ratio;
    this.transform.scale = next;
    this._applyTransform();
  }

  zoomBy(factor) {
    const r = this.stage.getBoundingClientRect();
    this.zoomAround(r.width / 2, r.height / 2, factor);
  }

  fitToStage() {
    const r = this.stage.getBoundingClientRect();
    const w = r.width || 1000;
    const h = r.height || 760;
    if (!this.layout) {
      this.transform = { x: w / 2, y: h / 2, scale: 1 };
      this._applyTransform();
      return;
    }
    const { bounds } = this.layout;
    const pad = w < 520 ? 18 : 38;
    const scale = Math.min(
      1.35,
      Math.max(this.minScale, Math.min((w - pad * 2) / bounds.width, (h - pad * 2) / bounds.height)),
    );
    this.transform = {
      scale,
      x: w / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
      y: h / 2 - ((bounds.minY + bounds.maxY) / 2) * scale,
    };
    this._applyTransform();
  }

  focusQuote(index) {
    const ql = this.layout?.quotes?.[index];
    if (!ql) return;
    const r = this.stage.getBoundingClientRect();
    const sx = ql.x * this.transform.scale + this.transform.x;
    const sy = ql.y * this.transform.scale + this.transform.y;
    const margin = 64;
    // Keep the whole highlighted ring framed if node is already comfortably on screen
    if (sx > margin && sx < r.width - margin && sy > margin && sy < r.height - margin) return;
    this.transform.x = r.width / 2 - ql.x * 0.45 * this.transform.scale;
    this.transform.y = r.height / 2 - ql.y * 0.45 * this.transform.scale;
    this._applyTransform();
  }

  clearAll() {
    [
      this.defs,
      this.layerReticle,
      this.layerRings,
      this.layerReplies,
      this.layerMoons,
      this.layerQuotes,
      this.layerLabels,
      this.layerCentre,
    ].forEach(clearEl);
    this.ringEls = [];
    this.quoteNodeEls = [];
    this.moonGroupEls = [];
    this.labelGroupEls = [];
    this.replyNodeEls = [];
    this.replyLinkEls = [];
    this.hideTooltip();
  }

  renderIdleReticle() {
    this.clearAll();
    this.layout = null;
    for (const r of [120, 185, 250, 315, 380, 445]) {
      this.layerReticle.appendChild(svgEl('circle', { cx: 0, cy: 0, r, class: 'reticle-ring' }));
    }
    this.layerReticle.appendChild(svgEl('line', { x1: -470, y1: 0, x2: 470, y2: 0, class: 'reticle-axis' }));
    this.layerReticle.appendChild(svgEl('line', { x1: 0, y1: -470, x2: 0, y2: 470, class: 'reticle-axis' }));
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      const r2 = deg % 90 === 0 ? 459 : 453;
      this.layerReticle.appendChild(
        svgEl('line', {
          x1: (Math.cos(rad) * 445).toFixed(1),
          y1: (Math.sin(rad) * 445).toFixed(1),
          x2: (Math.cos(rad) * r2).toFixed(1),
          y2: (Math.sin(rad) * r2).toFixed(1),
          class: 'reticle-tick',
        }),
      );
    }
    this.fitToStage();
  }

  render(threadState, { animate = true } = {}) {
    this.clearAll();
    this.hoveredQuoteIndex = -1;
    const rect = this.stage.getBoundingClientRect();
    const layout = computeOrbitLayout(threadState, {
      stageWidth: rect.width || 1072,
      stageHeight: rect.height || 842,
    });
    this.layout = layout;

    this._renderReticle(layout);
    this._renderInnerHalo(layout, threadState);
    this._renderQuoteOrbits(layout, { animate });
    this._renderCentreCard(layout, threadState);
    this.fitToStage();
    this._applyHighlightState();
  }

  _renderReticle(layout) {
    const ext = layout.outerR + 28;
    const gap = Math.max(layout.cardW, layout.cardH) * 0.56;
    for (const [x1, y1, x2, y2] of [
      [-ext, 0, -gap, 0],
      [gap, 0, ext, 0],
      [0, -ext, 0, -gap],
      [0, gap, 0, ext],
    ]) {
      this.layerReticle.appendChild(svgEl('line', { x1, y1, x2, y2, class: 'reticle-axis' }));
    }
    const r = layout.outerR;
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const len = deg % 90 === 0 ? 11 : deg % 45 === 0 ? 7 : 4;
      this.layerReticle.appendChild(
        svgEl('line', {
          x1: (Math.cos(rad) * r).toFixed(1),
          y1: (Math.sin(rad) * r).toFixed(1),
          x2: (Math.cos(rad) * (r + len)).toFixed(1),
          y2: (Math.sin(rad) * (r + len)).toFixed(1),
          class: 'reticle-tick',
        }),
      );
    }
  }

  _renderInnerHalo(layout, threadState) {
    const { halo } = layout;
    const ringR = halo.isEmpty ? halo.innerR : halo.outerR;

    this.layerRings.appendChild(
      svgEl('circle', {
        cx: 0,
        cy: 0,
        r: ringR,
        class: halo.isEmpty ? 'halo-ring is-empty' : 'halo-ring',
        'data-role': 'inner-halo',
      }),
    );

    for (let deg = 0; deg < 360; deg += 90) {
      const rad = (deg * Math.PI) / 180;
      this.layerRings.appendChild(
        svgEl('line', {
          x1: (Math.cos(rad) * (ringR - 4)).toFixed(1),
          y1: (Math.sin(rad) * (ringR - 4)).toFixed(1),
          x2: (Math.cos(rad) * (ringR + 4)).toFixed(1),
          y2: (Math.sin(rad) * (ringR + 4)).toFixed(1),
          stroke: 'var(--accent-reply)',
          'stroke-opacity': '0.5',
          'stroke-width': '1',
        }),
      );
    }

    const reported = threadState.root?.counts?.replies || 0;
    const loaded = threadState.replyTree?.loadedCount || 0;
    const caption = halo.isEmpty
      ? 'No direct replies'
      : reported > loaded
        ? `${formatCount(reported)} replies (${formatCount(loaded)} shown)`
        : `${formatCount(loaded)} ${loaded === 1 ? 'reply' : 'replies'}`;

    const ls = Math.min(1.3, layout.labelScale);
    const pillW = Math.round(caption.length * 6.1 * ls + 14);
    const pillH = Math.round(18 * ls);
    const g = svgEl('g', { 'data-role': 'inner-halo-label', transform: `translate(0 ${(-ringR).toFixed(1)})` });
    g.appendChild(svgEl('rect', { x: (-pillW / 2).toFixed(1), y: (-pillH / 2).toFixed(1), width: pillW, height: pillH, rx: 3, class: 'halo-label-bg' }));
    g.appendChild(
      svgEl(
        'text',
        { x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'halo-label', style: `font-size:${(11 * ls).toFixed(1)}px` },
        caption,
      ),
    );
    this.layerRings.appendChild(g);

    for (const l of halo.links) {
      const line = svgEl('line', { x1: l.x1.toFixed(1), y1: l.y1.toFixed(1), x2: l.x2.toFixed(1), y2: l.y2.toFixed(1), class: 'reply-link' });
      this.layerReplies.appendChild(line);
      this.replyLinkEls.push(line);
    }

    for (const pos of halo.nodes) {
      const post = pos.node.post;
      const ng = svgEl('g', {
        class: 'reply-node',
        transform: `translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Reply by @${post.author.handle}: ${post.text.slice(0, 80)}`,
      });
      ng.appendChild(svgEl('circle', { r: Math.max(7, pos.dotR + 3.5), fill: 'transparent' }));
      ng.appendChild(svgEl('circle', { r: pos.dotR.toFixed(1), class: 'reply-dot' }));

      const showTip = () => this.showTooltipForPost(post, pos.x, pos.y, { kind: 'Reply' });
      ng.addEventListener('pointerenter', showTip);
      ng.addEventListener('pointerleave', () => this.hideTooltip());
      ng.addEventListener('focus', showTip);
      ng.addEventListener('blur', () => this.hideTooltip());
      ng.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onSelectReply(pos.node);
      });
      ng.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.callbacks.onSelectReply(pos.node);
        }
      });
      this.layerReplies.appendChild(ng);
      this.replyNodeEls.push(ng);
    }
  }

  _renderQuoteOrbits(layout, { animate }) {
    const count = layout.quotes.length;
    const { labelScale } = layout;

    for (let i = 0; i < count; i += 1) {
      const ql = layout.quotes[i];
      const post = ql.quote.post;
      const stagger = Math.min(i * 22, 420);
      const circ = Math.round(2 * Math.PI * ql.orbitR);

      const ring = svgEl('circle', {
        cx: 0,
        cy: 0,
        r: ql.orbitR.toFixed(1),
        class: ['quote-ring', i === count - 1 ? 'is-outermost' : '', animate ? 'ring-draw' : ''].filter(Boolean).join(' '),
        'data-quote-index': i,
        style: animate ? `--ring-len:${circ};--ring-delay:${stagger}ms` : undefined,
      });
      this.layerRings.appendChild(ring);
      this.ringEls.push(ring);

      const moonG = svgEl('g', {
        class: animate ? 'moon-group node-settle' : 'moon-group',
        'data-quote-index': i,
        style: animate ? `--node-delay:${stagger + 140}ms` : undefined,
      });
      this._populateMoonGroup(moonG, ql);
      this.layerMoons.appendChild(moonG);
      this.moonGroupEls.push(moonG);

      const clipId = `quote-clip-${i}`;
      const clip = svgEl('clipPath', { id: clipId });
      clip.appendChild(svgEl('circle', { cx: 0, cy: 0, r: (ql.nodeR - 1.5).toFixed(1) }));
      this.defs.appendChild(clip);

      const nodeG = svgEl('g', {
        class: animate ? 'quote-node node-settle' : 'quote-node',
        transform: `translate(${ql.x.toFixed(1)} ${ql.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'data-quote-index': i,
        'data-score': post.score,
        'data-handle': post.author.handle,
        'aria-label': `Orbit ${ql.quote.rank} of ${count}: @${post.author.handle}, score ${post.score}, ${post.counts.replies} ${post.counts.replies === 1 ? 'reply' : 'replies'}`,
        style: animate ? `--node-delay:${stagger + 90}ms` : undefined,
      });
      nodeG.appendChild(svgEl('circle', { r: (ql.nodeR + 4.5).toFixed(1), class: 'quote-focus-ring' }));
      nodeG.appendChild(svgEl('circle', { r: ql.nodeR.toFixed(1), class: 'quote-halo' }));
      nodeG.appendChild(svgEl('circle', { r: (ql.nodeR - 1.5).toFixed(1), class: 'quote-fallback-fill' }));
      nodeG.appendChild(
        svgEl('text', { x: 0, y: 0, class: 'quote-fallback-initial', style: `font-size:${Math.round(ql.nodeR * 0.92)}px` }, initialFor(post.author)),
      );

      if (post.author.avatar) {
        const d = (ql.nodeR - 1.5) * 2;
        nodeG.appendChild(
          svgEl('image', {
            href: post.author.avatar,
            x: (-d / 2).toFixed(1),
            y: (-d / 2).toFixed(1),
            width: d.toFixed(1),
            height: d.toFixed(1),
            preserveAspectRatio: 'xMidYMid slice',
            'clip-path': `url(#${clipId})`,
          }),
        );
      }

      const onEnter = () => {
        this.setHoveredQuote(i);
        this.callbacks.onHoverQuote(i);
      };
      const onLeave = () => {
        this.setHoveredQuote(-1);
        this.callbacks.onHoverQuote(-1);
      };
      nodeG.addEventListener('pointerenter', onEnter);
      nodeG.addEventListener('pointerleave', onLeave);
      nodeG.addEventListener('focus', onEnter);
      nodeG.addEventListener('blur', () => {
        if (this.hoveredQuoteIndex === i) onLeave();
      });
      nodeG.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onSelectQuote(i);
      });
      nodeG.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.callbacks.onSelectQuote(i);
        }
      });

      this.layerQuotes.appendChild(nodeG);
      this.quoteNodeEls.push(nodeG);

      const labelG = svgEl('g', {
        class: animate ? 'quote-label-group node-settle' : 'quote-label-group',
        'data-quote-index': i,
        'data-label-visible': ql.labelVisible ? 'true' : 'false',
        style: animate ? `--node-delay:${stagger + 130}ms` : undefined,
      });
      if (!ql.labelVisible) labelG.setAttribute('opacity', '0');

      const lb = ql.labelBox;
      const padX = Math.round(6 * labelScale);
      labelG.appendChild(
        svgEl('rect', { x: lb.x.toFixed(1), y: lb.y.toFixed(1), width: lb.w.toFixed(1), height: lb.h.toFixed(1), rx: Math.round(4 * labelScale), class: 'quote-label-pill' }),
      );
      labelG.appendChild(
        svgEl(
          'text',
          { x: (lb.x + padX).toFixed(1), y: (lb.y + lb.h / 2).toFixed(1), 'dominant-baseline': 'central', class: 'quote-label-handle', style: `font-size:${(11.5 * labelScale).toFixed(1)}px` },
          ql.handleText,
        ),
      );
      labelG.appendChild(
        svgEl(
          'text',
          { x: (lb.x + lb.w - padX).toFixed(1), y: (lb.y + lb.h / 2).toFixed(1), 'text-anchor': 'end', 'dominant-baseline': 'central', class: 'quote-label-score', style: `font-size:${(10.5 * labelScale).toFixed(1)}px` },
          ql.scoreText,
        ),
      );
      this.layerLabels.appendChild(labelG);
      this.labelGroupEls.push(labelG);
    }
  }

  _populateMoonGroup(groupEl, ql) {
    clearEl(groupEl);
    const { moons, links, orbits } = ql.moonLayout;
    if (!moons.length) return;
    for (const r of orbits) {
      groupEl.appendChild(svgEl('circle', { cx: ql.x.toFixed(1), cy: ql.y.toFixed(1), r: r.toFixed(1), class: 'moon-orbit' }));
    }
    for (const l of links) {
      groupEl.appendChild(svgEl('line', { x1: l.x1.toFixed(1), y1: l.y1.toFixed(1), x2: l.x2.toFixed(1), y2: l.y2.toFixed(1), class: 'moon-link' }));
    }
    for (const m of moons) {
      groupEl.appendChild(svgEl('circle', { cx: m.x.toFixed(1), cy: m.y.toFixed(1), r: m.r.toFixed(1), class: 'moon-dot' }));
    }
  }

  updateQuoteMoons(quoteIndex, quoteItem) {
    const ql = this.layout?.quotes?.[quoteIndex];
    if (!ql) return;
    ql.quote = quoteItem;
    ql.moonLayout = layoutQuoteMoons(quoteItem.replyTree, ql.x, ql.y, ql.nodeR, ql.angle);
    const group = this.moonGroupEls[quoteIndex];
    if (group) this._populateMoonGroup(group, ql);
  }

  _renderCentreCard(layout, threadState) {
    const root = threadState.root;
    if (!root) return;

    const fo = svgEl('foreignObject', {
      x: (-layout.cardW / 2).toFixed(1),
      y: (-layout.cardH / 2).toFixed(1),
      width: layout.cardW,
      height: layout.cardH,
    });

    const card = el('div', `centre-card${this.centreSelected ? ' is-selected' : ''}`);
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('data-role', 'centre-post');
    card.setAttribute('aria-label', `Original post by ${root.author.displayName} (@${root.author.handle}). Press Enter to inspect.`);

    const authorRow = el('div', 'centre-author');
    if (root.author.avatar) {
      const av = el('img', 'centre-avatar');
      av.src = root.author.avatar;
      av.alt = '';
      authorRow.appendChild(av);
    }
    const authorText = el('div', 'centre-author-text');
    authorText.append(el('span', 'centre-name', root.author.displayName), el('span', 'centre-handle', `@${root.author.handle}`));
    authorRow.appendChild(authorText);

    const bodyEl = el('p', 'centre-text', root.text || '(No text)');
    card.append(authorRow, bodyEl);

    const embedLabel = summariseEmbed(root.embed);
    if (embedLabel) card.appendChild(el('span', 'centre-media-chip', embedLabel));

    const countsRow = el('div', 'centre-counts');
    for (const [val, lbl] of [
      [root.counts.likes, 'likes'],
      [root.counts.reposts, 'reposts'],
      [root.counts.replies, 'replies'],
      [root.counts.quotes, 'quotes'],
    ]) {
      const s = el('span');
      s.append(el('b', '', formatCount(val)), ` ${lbl}`);
      countsRow.appendChild(s);
    }
    card.appendChild(countsRow);

    const open = (e) => {
      e.stopPropagation();
      this.callbacks.onSelectCentre();
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open(e);
      }
    });

    fo.appendChild(card);
    this.layerCentre.appendChild(fo);
    this.centreCardEl = card;
  }

  setHoveredQuote(index) {
    this.hoveredQuoteIndex = index;
    this._applyHighlightState();
    const ql = this.layout?.quotes?.[index];
    if (ql) {
      this.showTooltipForPost(ql.quote.post, ql.x, ql.y, { kind: `Orbit ${ql.quote.rank}`, score: ql.quote.post.score });
    } else {
      this.hideTooltip();
    }
  }

  setSelection({ quoteIndex = -1, centre = false } = {}) {
    this.selectedQuoteIndex = quoteIndex;
    this.centreSelected = centre;
    if (this.centreCardEl) this.centreCardEl.classList.toggle('is-selected', centre);
    this._applyHighlightState();
  }

  _applyHighlightState() {
    const active = this.hoveredQuoteIndex >= 0 ? this.hoveredQuoteIndex : this.selectedQuoteIndex;
    const hasActive = active >= 0;

    for (const list of [this.ringEls, this.quoteNodeEls, this.moonGroupEls]) {
      list.forEach((node, i) => {
        node.classList.toggle('is-highlighted', i === active);
        node.classList.toggle('is-dimmed', hasActive && i !== active);
      });
    }
    this.labelGroupEls.forEach((node, i) => {
      const hit = i === active;
      node.classList.toggle('is-highlighted', hit);
      node.classList.toggle('is-dimmed', hasActive && !hit);
      if (node.getAttribute('data-label-visible') !== 'true') {
        node.setAttribute('opacity', hit ? '1' : '0');
      }
    });
    for (const node of [...this.replyNodeEls, ...this.replyLinkEls]) {
      node.classList.toggle('is-dimmed', hasActive);
    }
  }

  showTooltipForPost(post, wx, wy, { kind = '', score = null } = {}) {
    const sx = wx * this.transform.scale + this.transform.x;
    const sy = wy * this.transform.scale + this.transform.y;
    this.tooltip.textContent = '';

    const head = el('div', 'tooltip-head');
    head.appendChild(el('span', 'tooltip-author', `@${post.author.handle}`));
    if (score !== null) head.appendChild(el('span', 'tooltip-score', `Score ${formatCount(score)}`));
    else if (kind) head.appendChild(el('span', 'tooltip-score', kind));

    const meta = el('div', 'tooltip-meta');
    meta.append(
      el('span', '', `${formatCount(post.counts.replies)} ${post.counts.replies === 1 ? 'reply' : 'replies'}`),
      el('span', '', `${formatCount(post.counts.likes)} ${post.counts.likes === 1 ? 'like' : 'likes'}`),
    );
    this.tooltip.append(head, el('p', 'tooltip-excerpt', post.text || '(No text)'), meta);
    this.tooltip.hidden = false;

    const sr = this.stage.getBoundingClientRect();
    const tr = this.tooltip.getBoundingClientRect();
    const m = 12;
    let left = sx + 18;
    if (left + tr.width > sr.width - m) left = sx - tr.width - 18;
    left = Math.max(m, Math.min(sr.width - tr.width - m, left));
    const top = Math.max(m, Math.min(sr.height - tr.height - m, sy - tr.height / 2));
    this.tooltip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  hideTooltip() {
    this.tooltip.hidden = true;
  }

  focusQuoteNodeElement(index) {
    this.quoteNodeEls[index]?.focus();
  }
}
