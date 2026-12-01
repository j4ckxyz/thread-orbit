import { loadOrbitThread, readCachedAtUri, readThreadCache, resolveAtUri } from './api.js';
import { HERO_EXAMPLE_URL, REPLIES_EXAMPLE_URL, formatCount, parseBlueskyPostInput } from './parser.js';
import { OrbitMapRenderer } from './render-map.js';
import { OrbitUiRenderer } from './render-ui.js';

const THEME_KEY = 'orbit:theme';
const $ = (id) => document.getElementById(id);

class OrbitApp {
  constructor() {
    this.form = $('thread-form');
    this.input = $('post-url-input');
    this.clearBtn = $('clear-input-btn');
    this.loadBtn = $('load-btn');
    this.urlError = $('url-error');
    this.errorBanner = $('error-banner');
    this.errorBannerText = $('error-banner-text');
    this.landingOverlay = $('landing-overlay');
    this.stageMapKey = $('stage-map-key');
    this.mobileCentreMarker = $('mobile-centre-marker');
    this.mobileMapCaption = $('mobile-map-caption');
    this.statusReadout = $('status-readout');

    this.threadState = null;
    this.activeAbort = null;
    this.lastSubmittedUrl = '';
    this.selection = { type: null, quoteIndex: -1, replyNode: null };
    this.themeMode = this._loadTheme();

    this.map = new OrbitMapRenderer($('orbit-stage'), $('orbit-svg'), $('map-tooltip'), {
      onHoverQuote: (i) => this.ui.setHighlightedRow(i),
      onSelectQuote: (i) => this.selectQuote(i, { focusMap: false }),
      onSelectCentre: () => this.selectCentre(),
      onSelectReply: (n) => this.selectReply(n),
    });

    this.ui = new OrbitUiRenderer({
      onHoverRow: (i) => this.map.setHoveredQuote(i),
      onSelectRow: (i) => this.selectQuote(i, { focusMap: true }),
      onSelectTopQuote: () => {
        const count = this.threadState?.quotes?.length || 0;
        if (count > 0) this.selectQuote(count - 1, { focusMap: true });
      },
      onSelectCentre: () => this.selectCentre(),
    });

    this._applyTheme();
    this._bindEvents();
    this._initFromLocation();
  }

  _bindEvents() {
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitUrl(this.input.value);
    });
    this.input.addEventListener('input', () => {
      this.clearBtn.hidden = !this.input.value.length;
      this._setInlineError('');
    });
    this.clearBtn.addEventListener('click', () => {
      this.input.value = '';
      this.clearBtn.hidden = true;
      this._setInlineError('');
      this.input.focus();
    });

    const loadPreset = (url) => () => {
      this.input.value = url;
      this.clearBtn.hidden = false;
      this.submitUrl(url);
    };
    $('example-hero-btn').addEventListener('click', loadPreset(HERO_EXAMPLE_URL));
    $('landing-example-1').addEventListener('click', loadPreset(HERO_EXAMPLE_URL));
    $('landing-example-2').addEventListener('click', loadPreset(REPLIES_EXAMPLE_URL));

    $('retry-btn').addEventListener('click', () => {
      if (this.lastSubmittedUrl) this.submitUrl(this.lastSubmittedUrl, { bypassCache: true });
    });

    $('zoom-in-btn').addEventListener('click', () => this.map.zoomBy(1.25));
    $('zoom-out-btn').addEventListener('click', () => this.map.zoomBy(1 / 1.25));
    $('fit-btn').addEventListener('click', () => this.map.fitToStage());

    $('inspector-back-btn').addEventListener('click', () => this.closeInspector());
    $('inspector-close-btn').addEventListener('click', () => this.closeInspector());
    $('mobile-sheet-backdrop').addEventListener('click', () => this.closeInspector());
    $('inspector-prev-btn').addEventListener('click', () => this.cycleQuote(-1));
    $('inspector-next-btn').addEventListener('click', () => this.cycleQuote(1));

    $('theme-btn').addEventListener('click', () => {
      const order = ['auto', 'light', 'dark'];
      this.themeMode = order[(order.indexOf(this.themeMode) + 1) % 3];
      try {
        localStorage.setItem(THEME_KEY, this.themeMode);
      } catch { /* ignore */ }
      this._applyTheme();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.ui.isInspectorOpen()) {
        e.preventDefault();
        this.closeInspector();
        return;
      }
      if (document.activeElement?.matches('input, textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (this.threadState?.quotes?.length) {
          e.preventDefault();
          this.cycleQuote(1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (this.threadState?.quotes?.length) {
          e.preventDefault();
          this.cycleQuote(-1);
        }
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.map.zoomBy(1.2);
      } else if (e.key === '-') {
        e.preventDefault();
        this.map.zoomBy(1 / 1.2);
      } else if (e.key === '0') {
        e.preventDefault();
        this.map.fitToStage();
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (this.threadState) {
          this.map.render(this.threadState, { animate: false });
          this._syncSelectionVisuals();
        } else {
          this.map.fitToStage();
        }
        this.ui.updateScrollCues();
      }, 140);
    });
  }

  _initFromLocation() {
    const paramUrl = new URLSearchParams(window.location.search).get('url')?.trim();
    if (paramUrl) {
      this.input.value = paramUrl;
      this.clearBtn.hidden = false;
      this.submitUrl(paramUrl);
    } else {
      this.input.value = HERO_EXAMPLE_URL;
      this.clearBtn.hidden = false;
      this.ui.renderLedger(null);
    }
  }

  _setInlineError(msg) {
    this.urlError.textContent = msg;
    this.urlError.hidden = !msg;
    if (msg) this.input.setAttribute('aria-invalid', 'true');
    else this.input.removeAttribute('aria-invalid');
  }

  _setMapLoadedUi(loaded) {
    this.landingOverlay.hidden = loaded;
    if (this.stageMapKey) this.stageMapKey.hidden = !loaded;
    if (this.mobileCentreMarker) this.mobileCentreMarker.hidden = !loaded;
    if (this.mobileMapCaption) this.mobileMapCaption.hidden = !loaded;
  }

  _setStatus(text) {
    this.statusReadout.textContent = text;
    this.statusReadout.hidden = !text;
  }

  _loadTheme() {
    try {
      const s = localStorage.getItem(THEME_KEY);
      if (s === 'light' || s === 'dark' || s === 'auto') return s;
    } catch { /* ignore */ }
    return 'auto';
  }

  _applyTheme() {
    const root = document.documentElement;
    if (this.themeMode === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', this.themeMode);
    $('theme-icon-auto').hidden = this.themeMode !== 'auto';
    $('theme-icon-light').hidden = this.themeMode !== 'light';
    $('theme-icon-dark').hidden = this.themeMode !== 'dark';
    const labels = { auto: 'Automatic', light: 'Daylight chart', dark: 'Observatory night' };
    const btn = $('theme-btn');
    btn.title = `Colour theme: ${labels[this.themeMode]}`;
    btn.setAttribute('aria-label', `Switch colour theme (currently ${labels[this.themeMode].toLowerCase()})`);
  }

  async submitUrl(rawUrl, { bypassCache = false } = {}) {
    this._setInlineError('');
    this.errorBanner.hidden = true;

    const parsed = parseBlueskyPostInput(rawUrl);
    if (!parsed.ok) {
      this._setInlineError(parsed.error);
      this.input.focus();
      return;
    }

    this.activeAbort?.abort();
    const ctrl = new AbortController();
    this.activeAbort = ctrl;
    this.lastSubmittedUrl = rawUrl.trim();
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('url', this.lastSubmittedUrl);
      window.history.replaceState(null, '', u.toString());
    } catch { /* ignore */ }

    this.closeInspector();
    this.loadBtn.disabled = true;
    this._setStatus('Resolving Bluesky post...');

    const t0 = performance.now();
    let servedFromCache = false;

    try {
      let knownAtUri = parsed.atUri || (!bypassCache ? readCachedAtUri(parsed) : null);
      if (!bypassCache && knownAtUri) {
        const cached = readThreadCache(knownAtUri);
        if (cached) {
          servedFromCache = true;
          this._setMapLoadedUi(true);
          this.threadState = cached;
          this.map.render(cached, { animate: false });
          this.ui.renderLedger(cached);
          const ms = Math.round(performance.now() - t0);
          this._setStatus(this._summary(cached, true));
          window.__orbitPerf = { fromCache: true, cacheRenderMs: ms, totalMs: ms, uri: knownAtUri };
          this.loadBtn.disabled = false;
        }
      }

      if (!knownAtUri) knownAtUri = await resolveAtUri(parsed, { signal: ctrl.signal });

      const { state, perf } = await loadOrbitThread(
        { ...parsed, isDid: true, atUri: knownAtUri },
        {
          signal: ctrl.signal,
          onProgress: (msg) => {
            if (!servedFromCache) this._setStatus(msg);
          },
          onCentreReady: (c) => {
            if (servedFromCache) return;
            this._setMapLoadedUi(true);
            this.threadState = {
              uri: c.uri,
              root: c.root,
              replyTree: c.replyTree,
              quotes: [],
              meta: { fetchedQuotes: 0, visualisedQuotes: 0, totalQuotesReported: c.root.counts.quotes, sampled: false, hitFetchCap: false, unavailableQuotes: 0 },
            };
            this.map.render(this.threadState, { animate: true });
            this._setStatus('Centre post loaded. Fetching quote posts...');
          },
          onQuotesReady: (next) => {
            if (servedFromCache) return;
            this.threadState = next;
            this.map.render(next, { animate: true });
            this.ui.renderLedger(next);
            const pending = next.quotes.filter((q) => !q.repliesLoaded).length;
            if (pending) this._setStatus(`Mapped ${formatCount(next.quotes.length)} quote posts. Loading ${pending} reply clusters...`);
          },
          onQuoteRepliesReady: (q, live) => {
            if (servedFromCache) return;
            const idx = live.quotes.indexOf(q);
            if (idx >= 0) {
              this.map.updateQuoteMoons(idx, q);
              if (this.selection.type === 'quote' && this.selection.quoteIndex === idx && this.ui.isInspectorOpen()) {
                this._renderInspector();
              }
            }
          },
          onPartialError: (err) => {
            if (!servedFromCache) {
              this.errorBannerText.textContent = err.message;
              this.errorBanner.hidden = false;
            }
          },
        },
      );

      if (ctrl.signal.aborted) return;
      this._setMapLoadedUi(true);
      this.threadState = state;
      if (servedFromCache) {
        this.map.render(state, { animate: false });
        this.ui.renderLedger(state);
        this._syncSelectionVisuals();
        if (this.ui.isInspectorOpen()) this._renderInspector();
        window.__orbitPerf = { ...window.__orbitPerf, revalidatedMs: Math.round(performance.now() - t0) };
      } else {
        window.__orbitPerf = { ...perf, totalMs: Math.round(performance.now() - t0), fromCache: false, uri: state.uri };
      }
      this._setStatus(this._summary(state, false));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      this.errorBannerText.textContent = err?.message || 'Could not load that Bluesky thread. Please try again.';
      this.errorBanner.hidden = false;
      if (!this.threadState) this._setStatus('');
    } finally {
      if (this.activeAbort === ctrl) this.loadBtn.disabled = false;
    }
  }

  _summary(state, cached) {
    const r = state.root.counts.replies;
    const q = state.meta.visualisedQuotes;
    const base = `${formatCount(r)} direct ${r === 1 ? 'reply' : 'replies'}, ${formatCount(q)} ${q === 1 ? 'quote post' : 'quote posts'}`;
    return cached ? `${base}, cached` : base;
  }

  selectQuote(index, { focusMap = false } = {}) {
    if (!this.threadState?.quotes?.[index]) return;
    this.selection = { type: 'quote', quoteIndex: index, replyNode: null };
    this._syncSelectionVisuals();
    if (focusMap) this.map.focusQuote(index);
    this._renderInspector();
  }

  selectCentre() {
    if (!this.threadState?.root) return;
    this.selection = { type: 'centre', quoteIndex: -1, replyNode: null };
    this._syncSelectionVisuals();
    this._renderInspector();
  }

  selectReply(replyNode) {
    if (!this.threadState || !replyNode) return;
    this.selection = { type: 'reply', quoteIndex: -1, replyNode };
    this._syncSelectionVisuals();
    this._renderInspector();
  }

  cycleQuote(delta) {
    const quotes = this.threadState?.quotes;
    if (!quotes?.length) return;
    const cur = this.selection.type === 'quote' ? this.selection.quoteIndex : this.map.hoveredQuoteIndex;
    const next = cur >= 0 ? (cur + delta + quotes.length) % quotes.length : delta > 0 ? 0 : quotes.length - 1;
    if (this.ui.isInspectorOpen()) {
      this.selectQuote(next, { focusMap: true });
    } else {
      this.map.setHoveredQuote(next);
      this.map.focusQuoteNodeElement(next);
      this.ui.setHighlightedRow(next);
    }
  }

  closeInspector() {
    this.selection = { type: null, quoteIndex: -1, replyNode: null };
    this.ui.closeInspector();
    this._syncSelectionVisuals();
  }

  _syncSelectionVisuals() {
    const qi = this.selection.type === 'quote' ? this.selection.quoteIndex : -1;
    this.map.setSelection({ quoteIndex: qi, centre: this.selection.type === 'centre' });
    this.ui.setSelectedRow(qi);
  }

  _renderInspector() {
    if (!this.threadState) return;
    if (this.selection.type === 'quote') {
      const q = this.threadState.quotes[this.selection.quoteIndex];
      if (!q) return;
      this.ui.openInspector({
        mode: 'quote',
        post: q.post,
        replyTree: q.replyTree,
        rank: q.rank,
        totalQuotes: this.threadState.quotes.length,
        rootUri: this.threadState.uri,
        repliesLoading: !q.repliesLoaded,
        repliesError: q.repliesError,
      });
    } else if (this.selection.type === 'centre') {
      this.ui.openInspector({ mode: 'centre', post: this.threadState.root, replyTree: this.threadState.replyTree, rootUri: this.threadState.uri });
    } else if (this.selection.type === 'reply' && this.selection.replyNode) {
      const rn = this.selection.replyNode;
      this.ui.openInspector({
        mode: 'reply',
        post: rn.post,
        replyTree: { replies: rn.children || [], loadedCount: (rn.children || []).length, unavailableCount: 0, moreReplies: rn.moreReplies || 0 },
        rootUri: this.threadState.uri,
      });
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__orbitApp = new OrbitApp();
});
