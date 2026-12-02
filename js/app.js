import {
  ApiError,
  loadAllQuoteReplies,
  loadQuoteReplies,
  loadThread,
  readCachedAtUri,
  readThreadCache,
  writeThreadCache,
} from './api.js';
import {
  HERO_EXAMPLE_URL,
  INITIAL_DIRECT_REPLIES,
  INITIAL_QUOTES,
  REPLIES_EXAMPLE_URL,
  buildUrlSearch,
  computeThreadSummary,
  filterQuotes,
  filterReplyTree,
  formatCount,
  formatCountWithUnit,
  formatDirectSectionCount,
  formatQuotesSectionCount,
  formatSearchStatus,
  normaliseSearchQuery,
  parseBlueskyPostInput,
  parseUrlState,
  pluralise,
  sortDirectReplies,
  sortQuotes,
} from './parser.js';
import {
  createQuoteEntryElement,
  h,
  renderContentsRail,
  renderQuoteRepliesWell,
  renderReplyTree,
  renderRootPost,
  renderSummary,
  updateQuoteToggleButton,
} from './render-ui.js';

const THEME_STORAGE_KEY = 'threadline:theme';

class ThreadlineApp {
  constructor() {
    this.threadState = null;
    this.currentUrl = '';
    this.query = '';
    this.sort = 'engaged';
    this.filter = 'all';

    this.showAllDirectReplies = false;
    this.showAllQuotes = false;

    this.collapsedBranches = new Set();
    this.expandedBranches = new Set();
    this.expandedSiblings = new Set();

    this.expandedQuoteUris = new Set();
    this.loadingQuoteUris = new Set();
    this.quoteRowMap = new Map();

    this.activeAbortCtrl = null;
    this.bulkAbortCtrl = null;
    this.isBulkLoading = false;
    this.searchDebounceTimer = null;

    this.kbFocusedEl = null;
    this.shortcutsTriggerEl = null;
    this.scrollRaf = 0;

    this.perf = null;

    this._cacheDom();
    this._bindEvents();
    this._initTheme();
    this._exposeDebugHandle();
    this._bootFromUrl();
  }

  _cacheDom() {
    this.urlForm = document.getElementById('url-form');
    this.urlInput = document.getElementById('url-input');
    this.loadBtn = document.getElementById('load-btn');
    this.wordmarkLink = document.getElementById('wordmark-link');

    this.themeBtns = [
      document.getElementById('theme-toggle'),
      document.getElementById('theme-toggle-mobile'),
    ].filter(Boolean);
    this.shortcutsBtns = [
      document.getElementById('shortcuts-btn'),
      document.getElementById('shortcuts-btn-mobile'),
    ].filter(Boolean);
    this.shortcutsPopover = document.getElementById('shortcuts-popover');
    this.shortcutsCloseBtn = document.getElementById('shortcuts-close-btn');

    this.progressFills = Array.from(document.querySelectorAll('[data-progress-fill]'));
    this.mobileJumpStrip = document.getElementById('mobile-jump-strip');
    this.mobileRepliesCount = document.getElementById('mobile-replies-count');
    this.mobileQuotesCount = document.getElementById('mobile-quotes-count');
    this.mobileQuotesLink = document.querySelector('.mobile-jump-link[data-jump-target="section-quotes"]');
    this.mobileJumpLinks = Array.from(document.querySelectorAll('.mobile-jump-link'));

    this.statusRegion = document.getElementById('status-region');
    this.statusText = document.getElementById('status-text');
    this.statusActions = document.getElementById('status-actions');

    this.landingState = document.getElementById('landing-state');
    this.exampleBtn1 = document.getElementById('example-btn-1');
    this.exampleBtn2 = document.getElementById('example-btn-2');

    this.workspace = document.getElementById('workspace');
    this.railLinks = Array.from(document.querySelectorAll('[data-section-link]'));
    this.railRepliesCount = document.getElementById('rail-replies-count');
    this.railQuotesCount = document.getElementById('rail-quotes-count');
    this.railQuotesLink = document.querySelector('[data-section-link="section-quotes"]');
    this.railNotable = document.getElementById('rail-notable');
    this.railNotableList = document.getElementById('rail-notable-list');

    this.rootArticle = document.getElementById('section-original');
    this.rootPostBody = document.getElementById('root-post-body');
    this.summaryContent = document.getElementById('summary-content');

    this.searchInput = document.getElementById('search-input');
    this.searchClearBtn = document.getElementById('search-clear-btn');
    this.sortSelect = document.getElementById('sort-select');
    this.filterBtns = Array.from(document.querySelectorAll('.filter-btn'));
    this.toolbarStatus = document.getElementById('toolbar-status');

    this.repliesHeadingCount = document.getElementById('replies-heading-count');
    this.collapseAllBtn = document.getElementById('collapse-all-btn');
    this.expandAllBtn = document.getElementById('expand-all-btn');
    this.repliesList = document.getElementById('replies-list');
    this.repliesFooter = document.getElementById('replies-footer');

    this.quotesHeadingCount = document.getElementById('quotes-heading-count');
    this.quotesSubtitleText = document.getElementById('quotes-subtitle-text');
    this.quotesFormulaHelp = document.getElementById('quotes-formula-help');
    this.loadAllRepliesBtn = document.getElementById('load-all-replies-btn');
    this.bulkProgressWrap = document.getElementById('bulk-progress-wrap');
    this.bulkProgressText = document.getElementById('bulk-progress-text');
    this.bulkCancelBtn = document.getElementById('bulk-cancel-btn');
    this.allRepliesLoadedNote = document.getElementById('all-replies-loaded-note');
    this.quotesNotice = document.getElementById('quotes-notice');
    this.quotesList = document.getElementById('quotes-list');
    this.quotesFooter = document.getElementById('quotes-footer');
  }

  _exposeDebugHandle() {
    window.__threadline = {
      getState: () => ({
        url: this.currentUrl,
        query: this.query,
        sort: this.sort,
        filter: this.filter,
        perf: this.perf,
        thread: this.threadState,
        isBulkLoading: this.isBulkLoading,
        expandedQuoteCount: this.expandedQuoteUris.size,
      }),
      loadUrl: (url) => this.loadFromInput(url, { resetView: true }),
    };
  }

  _initTheme() {
    const syncAria = () => {
      const dark = this._isDarkTheme();
      for (const btn of this.themeBtns) {
        btn.setAttribute('aria-pressed', String(dark));
        btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
      }
    };
    syncAria();
    for (const btn of this.themeBtns) {
      btn.addEventListener('click', () => {
        const next = this._isDarkTheme() ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch {
          // Ignore storage errors
        }
        syncAria();
      });
    }
  }

  _isDarkTheme() {
    const explicit = document.documentElement.getAttribute('data-theme');
    if (explicit === 'dark') return true;
    if (explicit === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  }

  _prefersReducedMotion() {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  }

  _bindEvents() {
    this.urlForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.loadFromInput(this.urlInput.value, { resetView: true });
    });

    this.wordmarkLink.addEventListener('click', (e) => {
      if (this.threadState) {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: this._prefersReducedMotion() ? 'auto' : 'smooth' });
      }
    });

    this.exampleBtn1.addEventListener('click', () => {
      this.urlInput.value = HERO_EXAMPLE_URL;
      this.loadFromInput(HERO_EXAMPLE_URL, { resetView: true });
    });

    this.exampleBtn2.addEventListener('click', () => {
      this.urlInput.value = REPLIES_EXAMPLE_URL;
      this.loadFromInput(REPLIES_EXAMPLE_URL, { resetView: true });
    });

    this.searchInput.addEventListener('input', () => {
      this.query = this.searchInput.value;
      this.searchClearBtn.hidden = !this.query.length;
      this._renderDiscussion();
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = setTimeout(() => this._syncUrlState(), 250);
    });

    this.searchClearBtn.addEventListener('click', () => {
      this.query = '';
      this.searchInput.value = '';
      this.searchClearBtn.hidden = true;
      this._syncUrlState();
      this._renderDiscussion();
      this.searchInput.focus();
    });

    this.sortSelect.addEventListener('change', () => {
      this.sort = this.sortSelect.value;
      this._syncUrlState();
      this._renderDiscussion();
    });

    for (const btn of this.filterBtns) {
      btn.addEventListener('click', () => {
        const nextFilter = btn.getAttribute('data-filter') || 'all';
        if (nextFilter === this.filter) return;
        this.filter = nextFilter;
        this._syncFilterButtons();
        this._syncUrlState();
        this._renderDiscussion();
      });
    }

    this.collapseAllBtn.addEventListener('click', () => this._collapseAllDirectBranches());
    this.expandAllBtn.addEventListener('click', () => this._expandAllDirectBranches());

    this.loadAllRepliesBtn.addEventListener('click', () => this._startBulkLoadQuoteReplies());
    this.bulkCancelBtn.addEventListener('click', () => this._cancelBulkLoadQuoteReplies());

    for (const btn of this.shortcutsBtns) {
      btn.addEventListener('click', () => this._toggleShortcutsPopover(btn));
    }
    this.shortcutsCloseBtn.addEventListener('click', () => this._closeShortcutsPopover());

    // Outline and mobile jump strip links move focus cleanly to target heading
    const handleSectionJump = (link, targetId) => {
      link.addEventListener('click', (e) => {
        const target = document.getElementById(targetId);
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: 'instant', block: 'start' });
        const heading = target.querySelector('h2[tabindex="-1"]') || target;
        heading.focus({ preventScroll: true });
      });
    };

    for (const link of this.railLinks) {
      handleSectionJump(link, link.getAttribute('data-section-link'));
    }
    for (const link of this.mobileJumpLinks) {
      handleSectionJump(link, link.getAttribute('data-jump-target'));
    }

    window.addEventListener('scroll', () => this._scheduleScrollUpdate(), { passive: true });
    window.addEventListener('resize', () => this._scheduleScrollUpdate(), { passive: true });
    window.addEventListener('keydown', (e) => this._handleKeydown(e));

    document.addEventListener('click', (e) => {
      if (this.shortcutsPopover.hidden) return;
      const inPopover = this.shortcutsPopover.contains(e.target);
      const inTrigger = this.shortcutsBtns.some((b) => b.contains(e.target));
      if (!inPopover && !inTrigger) {
        this._closeShortcutsPopover(false);
      }
    });
  }

  _bootFromUrl() {
    const state = parseUrlState(window.location.search);
    this.query = state.q;
    this.sort = state.sort;
    this.filter = state.filter;

    this.searchInput.value = this.query;
    this.searchClearBtn.hidden = !this.query.length;
    this.sortSelect.value = this.sort;
    this._syncFilterButtons();

    if (state.url) {
      this.urlInput.value = state.url;
      this.loadFromInput(state.url, { resetView: false });
    }
  }

  _syncFilterButtons() {
    for (const btn of this.filterBtns) {
      const active = btn.getAttribute('data-filter') === this.filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  _syncUrlState() {
    if (!this.currentUrl) return;
    const search = buildUrlSearch({
      url: this.currentUrl,
      q: this.query,
      sort: this.sort,
      filter: this.filter,
    });
    const next = `${window.location.pathname}${search}${window.location.hash}`;
    window.history.replaceState(null, '', next);
  }

  _setStatus(message, { isError = false, retryFn = null } = {}) {
    if (!message) {
      this.statusRegion.hidden = true;
      this.statusRegion.classList.remove('is-error');
      this.statusText.textContent = '';
      this.statusActions.textContent = '';
      return;
    }
    this.statusRegion.hidden = false;
    this.statusRegion.classList.toggle('is-error', isError);
    this.statusText.textContent = message;
    this.statusActions.textContent = '';
    if (retryFn) {
      const btn = h('button', 'text-action-btn', 'Retry');
      btn.type = 'button';
      btn.addEventListener('click', retryFn);
      this.statusActions.appendChild(btn);
    }
  }

  async loadFromInput(rawInput, { resetView = true } = {}) {
    const parsed = parseBlueskyPostInput(rawInput);
    if (!parsed.ok) {
      this._setStatus(parsed.error, { isError: true });
      return;
    }

    this._cancelBulkLoadQuoteReplies();
    if (this.activeAbortCtrl) {
      this.activeAbortCtrl.abort();
    }
    const ctrl = new AbortController();
    this.activeAbortCtrl = ctrl;

    this.currentUrl = rawInput.trim();
    if (resetView) {
      this.query = '';
      this.sort = 'engaged';
      this.filter = 'all';
      this.searchInput.value = '';
      this.searchClearBtn.hidden = true;
      this.sortSelect.value = 'engaged';
      this._syncFilterButtons();
    }

    this.showAllDirectReplies = false;
    this.showAllQuotes = false;
    this.collapsedBranches.clear();
    this.expandedBranches.clear();
    this.expandedSiblings.clear();
    this.expandedQuoteUris.clear();
    this.loadingQuoteUris.clear();
    this.quoteRowMap.clear();
    this._clearKbFocus();
    this._syncUrlState();

    this.loadBtn.disabled = true;

    const tStart = performance.now();
    const cachedAtUri = readCachedAtUri(parsed);
    const cachedThread = cachedAtUri ? readThreadCache(cachedAtUri) : null;

    if (cachedThread) {
      this.threadState = cachedThread;
      this.perf = {
        fromCache: true,
        rootMs: Math.round(performance.now() - tStart),
        totalMs: Math.round(performance.now() - tStart),
      };
      this._showWorkspace();
      this._renderAll();
      this._setStatus('');
      this.loadBtn.disabled = false;
      // Quietly revalidate in background
      this._revalidateInBackground(parsed, ctrl.signal);
      return;
    }

    this._setStatus('Loading thread from Bluesky…');

    try {
      const { state, perf } = await loadThread(parsed, {
        signal: ctrl.signal,
        onProgress: (msg) => this._setStatus(msg),
        onRootReady: (rootData, p) => {
          if (ctrl.signal.aborted) return;
          this.threadState = {
            uri: rootData.uri,
            root: rootData.root,
            replyTree: rootData.replyTree,
            quotes: [],
            meta: {
              fetchedQuotes: 0,
              totalQuotesReported: rootData.root.counts.quotes,
              hitFetchCap: false,
              unavailableQuotes: 0,
            },
            quotesPending: true,
          };
          this.perf = { ...p };
          this._showWorkspace();
          this._renderAll();
        },
        onQuotesReady: (fullState, p) => {
          if (ctrl.signal.aborted) return;
          this.threadState = fullState;
          this.perf = { ...p };
          this._showWorkspace();
          this._renderAll();
        },
        onPartialError: (err) => {
          if (ctrl.signal.aborted) return;
          this._setStatus(err.message || 'Some quote posts could not be loaded.', {
            isError: true,
            retryFn: () => this.loadFromInput(this.currentUrl, { resetView: false }),
          });
        },
      });

      if (!ctrl.signal.aborted) {
        this.threadState = state;
        this.perf = perf;
        if (!this.statusRegion.classList.contains('is-error')) {
          this._setStatus('');
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError' || ctrl.signal.aborted) return;
      const retryable = !(err instanceof ApiError) || err.retryable !== false;
      this._setStatus(err?.message || 'Failed to load Bluesky thread.', {
        isError: true,
        retryFn: retryable ? () => this.loadFromInput(this.currentUrl, { resetView: false }) : null,
      });
    } finally {
      if (this.activeAbortCtrl === ctrl) {
        this.loadBtn.disabled = false;
      }
    }
  }

  async _revalidateInBackground(parsed, signal) {
    try {
      const { state, perf } = await loadThread(parsed, { signal });
      if (signal.aborted || !this.threadState || this.threadState.uri !== state.uri) return;
      // Preserve any quote replies already loaded in this session
      const existingByUri = new Map(this.threadState.quotes.map((q) => [q.post.uri, q]));
      for (const q of state.quotes) {
        const prev = existingByUri.get(q.post.uri);
        if (prev?.repliesLoaded && prev.post.counts.replies > 0) {
          q.replyTree = prev.replyTree;
          q.repliesLoaded = true;
          q.repliesError = prev.repliesError;
        }
      }
      this.threadState = state;
      if (this.perf) {
        this.perf.revalidatedMs = perf.totalMs;
      }
      this._renderAll();
    } catch {
      // Silent background revalidation failure preserves cached view
    }
  }

  _showWorkspace() {
    this.landingState.hidden = true;
    this.workspace.hidden = false;
    this.mobileJumpStrip.hidden = false;
  }

  _renderAll() {
    if (!this.threadState?.root) return;
    const summary = computeThreadSummary(this.threadState);

    this.rootArticle.setAttribute('data-kb-item', 'root');
    this.rootArticle.setAttribute('data-post-url', this.threadState.root.url);

    renderRootPost(this.rootPostBody, this.threadState.root, this.query);
    renderSummary(this.summaryContent, summary, {
      onJumpQuote: (uri) => this._jumpToQuote(uri),
    });
    renderContentsRail({
      summary,
      railRepliesCount: this.railRepliesCount,
      railQuotesCount: this.railQuotesCount,
      railQuotesLink: this.railQuotesLink,
      railNotable: this.railNotable,
      railNotableList: this.railNotableList,
      mobileRepliesCount: this.mobileRepliesCount,
      mobileQuotesCount: this.mobileQuotesCount,
      mobileQuotesLink: this.mobileQuotesLink,
      onJumpQuote: (uri) => this._jumpToQuote(uri),
    });

    this._renderDiscussion();
    this._scheduleScrollUpdate();
  }

  _renderDiscussion() {
    if (!this.threadState?.root) return;
    const summary = computeThreadSummary(this.threadState);
    const q = normaliseSearchQuery(this.query);
    const rootAuthorDid = this.threadState.root.author?.did || '';

    // Re-highlight root post when search changes
    renderRootPost(this.rootPostBody, this.threadState.root, this.query);

    // 1. Direct replies: sort -> filter
    const sortedReplies = sortDirectReplies(this.threadState.replyTree?.replies || [], {
      sort: this.sort,
      rootAuthorDid,
    });
    const filteredReplies = filterReplyTree(sortedReplies, {
      query: q,
      filter: this.filter,
      isTopLevel: true,
    });

    // 2. Quote posts: sort -> filter
    const sortedQuotes = sortQuotes(this.threadState.quotes || [], this.sort);
    const filteredQuotes = filterQuotes(sortedQuotes, {
      query: q,
      filter: this.filter,
    });

    this._renderToolbarStatus({
      q,
      filteredReplies,
      filteredQuotes,
      summary,
    });

    this._renderDirectRepliesSection(filteredReplies, summary, rootAuthorDid, q);
    this._renderQuotesSection(filteredQuotes, summary, rootAuthorDid, q);
    this._syncBulkQuotesControls(summary);
  }

  _renderToolbarStatus({ q, filteredReplies, filteredQuotes, summary }) {
    const unloaded = summary.unloadedQuotesWithReplies;
    this.toolbarStatus.textContent = '';

    let leadText = '';
    if (q) {
      leadText = formatSearchStatus({
        directMatches: filteredReplies.directMatchCount,
        nestedMatches: filteredReplies.nestedMatchCount,
        quoteMatches: filteredQuotes.quoteMatches,
        quoteMatchedOnlyInReplies: filteredQuotes.quoteMatchedOnlyInReplies,
        quoteOnlyReplyMatchCount: filteredQuotes.quoteOnlyReplyMatchCount,
        quoteReplyMatches: filteredQuotes.quoteReplyMatches,
        unloadedWithRepliesCount: unloaded,
        includeUnloadedNote: false,
      });
    } else if (this.filter !== 'all') {
      leadText = `Showing ${formatCountWithUnit(filteredReplies.nodes.length, 'direct reply', 'direct replies')} and ${formatCountWithUnit(filteredQuotes.items.length, 'quote post', 'quote posts')}.`;
    }

    if (leadText) {
      this.toolbarStatus.appendChild(document.createTextNode(leadText));
    }

    if (unloaded > 0) {
      if (leadText) {
        this.toolbarStatus.appendChild(document.createTextNode(' '));
      }
      if (this.isBulkLoading) {
        this.toolbarStatus.appendChild(document.createTextNode('Loading quote replies to include them in search…'));
      } else {
        this.toolbarStatus.appendChild(document.createTextNode('Some quote replies are not loaded. '));
        const btn = h('button', 'inline-action-btn', 'Load all quote replies');
        btn.type = 'button';
        btn.setAttribute('data-inline-load-quote-replies', 'true');
        btn.addEventListener('click', () => this._startBulkLoadQuoteReplies());
        this.toolbarStatus.appendChild(btn);
        this.toolbarStatus.appendChild(document.createTextNode(' to search them.'));
      }
    }
  }

  _renderDirectRepliesSection(filteredReplies, summary, rootAuthorDid, q) {
    const nodes = filteredReplies.nodes;
    const totalDirect = summary.directReported;
    const nestedLoaded = summary.nestedLoaded;

    if (q || this.filter !== 'all') {
      this.repliesHeadingCount.textContent = `${formatCount(nodes.length)} matching of ${formatCount(totalDirect)} direct`;
    } else {
      this.repliesHeadingCount.textContent = formatDirectSectionCount(totalDirect, nestedLoaded);
    }

    const hasNestedBranches = nodes.some((n) => n.children?.length > 0);
    this.collapseAllBtn.hidden = !hasNestedBranches;
    this.expandAllBtn.hidden = !hasNestedBranches;

    this.repliesList.textContent = '';
    this.repliesFooter.textContent = '';

    if (!nodes.length) {
      let emptyMsg;
      if (q || this.filter !== 'all') {
        emptyMsg = 'No direct replies match the current search or filter.';
      } else if (summary.quoteCount > 0) {
        emptyMsg = 'No direct replies. Discussion took place in quote posts below.';
      } else {
        emptyMsg = 'No direct replies to this post yet.';
      }
      this.repliesList.appendChild(h('p', 'section-empty', emptyMsg));
      return;
    }

    const revealAll = this.showAllDirectReplies || Boolean(q) || this.filter !== 'all';
    const visibleNodes = revealAll ? nodes : nodes.slice(0, INITIAL_DIRECT_REPLIES);

    this.repliesList.appendChild(
      renderReplyTree(visibleNodes, {
        parentHandle: this.threadState.root.author.handle,
        depth: 1,
        query: this.query,
        rootAuthorDid,
        isQuoteWell: false,
        collapsedBranches: this.collapsedBranches,
        expandedBranches: this.expandedBranches,
        expandedSiblings: this.expandedSiblings,
        topLevelCollapsedStartIndex: INITIAL_DIRECT_REPLIES,
        onToggleBranch: (uri, expand) => {
          if (expand) {
            this.collapsedBranches.delete(uri);
            this.expandedBranches.add(uri);
          } else {
            this.expandedBranches.delete(uri);
            this.collapsedBranches.add(uri);
          }
          this._renderDiscussion();
        },
        onExpandSiblings: (uri) => {
          this.expandedSiblings.add(uri);
          this._renderDiscussion();
        },
      }),
    );

    if (!revealAll && nodes.length > INITIAL_DIRECT_REPLIES) {
      const btn = h(
        'button',
        'show-all-btn',
        `Show all ${formatCount(nodes.length)} direct replies`,
      );
      btn.type = 'button';
      btn.addEventListener('click', () => {
        this.showAllDirectReplies = true;
        this._renderDiscussion();
      });
      this.repliesFooter.appendChild(btn);
    } else if (!q && this.filter === 'all' && this.threadState.replyTree?.moreReplies > 0) {
      const p = h('p', 'reply-more-note');
      const a = h(
        'a',
        '',
        `${formatCount(this.threadState.replyTree.moreReplies)} additional ${pluralise(this.threadState.replyTree.moreReplies, 'reply', 'replies')} available on Bluesky`,
      );
      a.href = this.threadState.root.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      p.appendChild(a);
      this.repliesFooter.appendChild(p);
    }
  }

  _syncQuotesSubtitle() {
    if (!this.quotesSubtitleText) return;
    const isEngaged = this.sort === 'engaged';
    const labels = {
      engaged: 'Ranked by engagement, most first',
      replied: 'Ranked by direct replies, most first',
      oldest: 'Ordered oldest first',
      newest: 'Ordered newest first',
    };
    this.quotesSubtitleText.textContent = labels[this.sort] || labels.engaged;
    this.quotesSubtitleText.hidden = isEngaged;
    if (this.quotesFormulaHelp) {
      this.quotesFormulaHelp.hidden = !isEngaged;
      if (!isEngaged) {
        this.quotesFormulaHelp.open = false;
      }
    }
  }

  _renderQuotesSection(filteredQuotes, summary, rootAuthorDid, q) {
    const items = filteredQuotes.items;
    const totalQuotes = summary.quoteCount;

    this._syncQuotesSubtitle();

    if (this.threadState.quotesPending) {
      this.quotesHeadingCount.textContent = formatCount(summary.quoteReported);
      this.quotesList.textContent = '';
      this.quotesFooter.textContent = '';
      this.quotesNotice.hidden = false;
      this.quotesNotice.textContent = 'Loading quote posts…';
      return;
    }

    if (q || this.filter !== 'all') {
      this.quotesHeadingCount.textContent = `${formatCount(items.length)} matching of ${formatCount(totalQuotes)}`;
    } else {
      this.quotesHeadingCount.textContent = formatQuotesSectionCount(
        summary.quoteCount,
        summary.quoteReported,
        summary.unavailableQuotes,
      );
    }

    const noticeParts = [];
    if (summary.hitFetchCap && summary.quoteReported > summary.quoteCount) {
      noticeParts.push(
        `Showing ${formatCount(summary.quoteCount)} of ${formatCount(summary.quoteReported)} quote posts.`,
      );
    }
    if (summary.unavailableQuotes > 0) {
      noticeParts.push(
        `${formatCountWithUnit(summary.unavailableQuotes, 'quote post', 'quote posts')} unavailable (deleted or blocked).`,
      );
    }
    this.quotesNotice.textContent = noticeParts.join(' ');
    this.quotesNotice.hidden = !noticeParts.length;

    this.quotesList.textContent = '';
    this.quotesFooter.textContent = '';
    this.quoteRowMap.clear();

    if (!items.length) {
      const emptyMsg =
        q || this.filter !== 'all'
          ? 'No quote posts match the current search or filter.'
          : 'This post has no public quote posts yet.';
      const li = h('li');
      li.appendChild(h('p', 'section-empty', emptyMsg));
      this.quotesList.appendChild(li);
      return;
    }

    const revealAll = this.showAllQuotes || Boolean(q) || this.filter !== 'all';
    const visibleItems = revealAll ? items : items.slice(0, INITIAL_QUOTES);

    visibleItems.forEach((item, idx) => {
      const uri = item.quote.post.uri;
      const autoExpandForSearch = Boolean(q && item.replyMatchCount > 0);
      const isExpanded = autoExpandForSearch || this.expandedQuoteUris.has(uri);
      const isLoading = this.loadingQuoteUris.has(uri);

      const rowObj = createQuoteEntryElement(item, {
        rank: idx + 1,
        totalQuotes: items.length,
        rootUri: this.threadState.uri,
        rootAuthorDid,
        query: this.query,
        isExpanded,
        isLoading,
        collapsedBranches: this.collapsedBranches,
        expandedBranches: this.expandedBranches,
        expandedSiblings: this.expandedSiblings,
        onToggleQuoteReplies: (quote, opts) => this._toggleQuoteReplies(quote, opts),
        onRetryQuoteReplies: (quote) => this._retryQuoteReplies(quote),
        onToggleBranch: (branchUri, expand) => {
          if (expand) {
            this.collapsedBranches.delete(branchUri);
            this.expandedBranches.add(branchUri);
          } else {
            this.expandedBranches.delete(branchUri);
            this.collapsedBranches.add(branchUri);
          }
          this._refreshSingleQuoteWell(item.quote);
        },
        onExpandSiblings: (branchUri) => {
          this.expandedSiblings.add(branchUri);
          this._refreshSingleQuoteWell(item.quote);
        },
      });

      this.quoteRowMap.set(uri, { ...rowObj, item });
      this.quotesList.appendChild(rowObj.li);
    });

    if (!revealAll && items.length > INITIAL_QUOTES) {
      const btn = h(
        'button',
        'show-all-btn',
        `Show all ${formatCount(items.length)} quote posts`,
      );
      btn.type = 'button';
      btn.addEventListener('click', () => {
        this.showAllQuotes = true;
        this._renderDiscussion();
      });
      this.quotesFooter.appendChild(btn);
    }
  }

  _syncBulkQuotesControls(summary) {
    if (!summary || this.threadState?.quotesPending) {
      this.loadAllRepliesBtn.hidden = true;
      this.bulkProgressWrap.hidden = true;
      this.allRepliesLoadedNote.hidden = true;
      return;
    }

    if (this.isBulkLoading) {
      this.loadAllRepliesBtn.hidden = true;
      this.bulkProgressWrap.hidden = false;
      this.allRepliesLoadedNote.hidden = true;
      return;
    }

    this.bulkProgressWrap.hidden = true;

    if (summary.totalQuotesWithReplies === 0) {
      this.loadAllRepliesBtn.hidden = true;
      this.allRepliesLoadedNote.hidden = true;
      return;
    }

    if (summary.unloadedQuotesWithReplies > 0) {
      this.loadAllRepliesBtn.hidden = false;
      this.loadAllRepliesBtn.textContent = 'Load all quote replies';
      this.loadAllRepliesBtn.setAttribute(
        'aria-label',
        `Load all quote replies across ${formatCountWithUnit(summary.unloadedQuotesWithReplies, 'quote post', 'quote posts')}`,
      );
      this.allRepliesLoadedNote.hidden = true;
    } else {
      this.loadAllRepliesBtn.hidden = true;
      this.allRepliesLoadedNote.hidden = false;
    }
  }

  async _toggleQuoteReplies(quote, { forceCollapse = false, scrollBack = false } = {}) {
    const uri = quote.post.uri;
    const row = this.quoteRowMap.get(uri);
    const isCurrentlyExpanded = this.expandedQuoteUris.has(uri) || Boolean(row?.well && !row.well.hidden);

    if (forceCollapse || isCurrentlyExpanded) {
      this.expandedQuoteUris.delete(uri);
      this._refreshSingleQuoteWell(quote);
      if (scrollBack) {
        const entry = this.quoteRowMap.get(uri)?.li;
        if (entry) {
          const rect = entry.getBoundingClientRect();
          const topThreshold = window.innerWidth <= 920 ? 52 : 120;
          if (rect.top < topThreshold) {
            entry.scrollIntoView({
              behavior: this._prefersReducedMotion() ? 'auto' : 'smooth',
              block: 'start',
            });
          }
        }
      }
      return;
    }

    this.expandedQuoteUris.add(uri);

    if (quote.repliesLoaded && !quote.repliesError) {
      this._refreshSingleQuoteWell(quote);
      return;
    }

    await this._fetchAndRenderSingleQuote(quote);
  }

  async _retryQuoteReplies(quote) {
    quote.repliesError = false;
    quote.repliesLoaded = false;
    this.expandedQuoteUris.add(quote.post.uri);
    await this._fetchAndRenderSingleQuote(quote);
  }

  async _fetchAndRenderSingleQuote(quote) {
    const uri = quote.post.uri;
    this.loadingQuoteUris.add(uri);
    this._refreshSingleQuoteWell(quote);

    try {
      const { replyTree } = await loadQuoteReplies(uri);
      quote.replyTree = replyTree;
      quote.repliesLoaded = true;
      quote.repliesError = false;
      if (this.threadState) {
        writeThreadCache(this.threadState.uri, this.threadState);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        quote.repliesError = true;
      }
    } finally {
      this.loadingQuoteUris.delete(uri);
      this._refreshSingleQuoteWell(quote);
      this._refreshSummaryAndControls();
    }
  }

  _refreshSingleQuoteWell(quote) {
    const uri = quote.post.uri;
    const row = this.quoteRowMap.get(uri);
    if (!row) return;

    const q = normaliseSearchQuery(this.query);
    let replyTreeForView = quote.replyTree;
    if (q && quote.repliesLoaded && quote.replyTree?.replies?.length) {
      const filtered = filterReplyTree(quote.replyTree.replies, {
        query: q,
        filter: 'all',
        isTopLevel: false,
      });
      replyTreeForView = { ...quote.replyTree, replies: filtered.nodes };
    }

    const isExpanded = this.expandedQuoteUris.has(uri);
    const isLoading = this.loadingQuoteUris.has(uri);

    updateQuoteToggleButton(row.toggleBtn, quote.post, { isExpanded, isLoading });
    row.well.hidden = !isExpanded && !isLoading;

    if (isExpanded || isLoading) {
      renderQuoteRepliesWell(row.well, quote, {
        replyTree: replyTreeForView,
        isLoading,
        query: this.query,
        rootAuthorDid: this.threadState?.root?.author?.did || '',
        collapsedBranches: this.collapsedBranches,
        expandedBranches: this.expandedBranches,
        expandedSiblings: this.expandedSiblings,
        onToggleBranch: (branchUri, expand) => {
          if (expand) {
            this.collapsedBranches.delete(branchUri);
            this.expandedBranches.add(branchUri);
          } else {
            this.expandedBranches.delete(branchUri);
            this.collapsedBranches.add(branchUri);
          }
          this._refreshSingleQuoteWell(quote);
        },
        onExpandSiblings: (branchUri) => {
          this.expandedSiblings.add(branchUri);
          this._refreshSingleQuoteWell(quote);
        },
        onHideBottom: () => this._toggleQuoteReplies(quote, { forceCollapse: true, scrollBack: true }),
        onRetry: () => this._retryQuoteReplies(quote),
      });
    } else {
      row.well.textContent = '';
    }
  }

  _refreshSummaryAndControls() {
    if (!this.threadState) return;
    const summary = computeThreadSummary(this.threadState);
    renderSummary(this.summaryContent, summary, {
      onJumpQuote: (uri) => this._jumpToQuote(uri),
    });
    this._syncBulkQuotesControls(summary);

    // Update toolbar status (e.g. unloaded thread count) without disturbing DOM
    const q = normaliseSearchQuery(this.query);
    const rootAuthorDid = this.threadState.root.author?.did || '';
    const sortedReplies = sortDirectReplies(this.threadState.replyTree?.replies || [], {
      sort: this.sort,
      rootAuthorDid,
    });
    const filteredReplies = filterReplyTree(sortedReplies, { query: q, filter: this.filter, isTopLevel: true });
    const sortedQuotes = sortQuotes(this.threadState.quotes || [], this.sort);
    const filteredQuotes = filterQuotes(sortedQuotes, { query: q, filter: this.filter });
    this._renderToolbarStatus({ q, filteredReplies, filteredQuotes, summary });
  }

  async _startBulkLoadQuoteReplies() {
    if (!this.threadState || this.isBulkLoading) return;
    const pending = this.threadState.quotes.filter((q) => q.post.counts.replies > 0 && !q.repliesLoaded);
    if (!pending.length) return;

    this.isBulkLoading = true;
    const ctrl = new AbortController();
    this.bulkAbortCtrl = ctrl;

    this._refreshSummaryAndControls();
    this.bulkProgressText.textContent = `Loading quote replies 0 of ${formatCount(pending.length)}…`;

    try {
      const result = await loadAllQuoteReplies(this.threadState.quotes, {
        concurrency: 4,
        signal: ctrl.signal,
        onProgress: ({ done, total }) => {
          if (ctrl.signal.aborted) return;
          this.bulkProgressText.textContent = `Loading quote replies ${formatCount(done)} of ${formatCount(total)}…`;
        },
        onItemLoaded: (quote) => {
          if (ctrl.signal.aborted) return;
          if (quote.repliesLoaded && !quote.repliesError) {
            this.expandedQuoteUris.add(quote.post.uri);
            this._refreshSingleQuoteWell(quote);
          }
        },
      });

      if (!result.cancelled && this.threadState) {
        writeThreadCache(this.threadState.uri, this.threadState);
      }
    } finally {
      if (this.bulkAbortCtrl === ctrl) {
        this.bulkAbortCtrl = null;
        this.isBulkLoading = false;
      }
      if (this.threadState) {
        if (normaliseSearchQuery(this.query)) {
          this._renderDiscussion();
        }
        this._refreshSummaryAndControls();
      }
    }
  }

  _cancelBulkLoadQuoteReplies() {
    if (this.bulkAbortCtrl) {
      this.bulkAbortCtrl.abort();
      this.bulkAbortCtrl = null;
    }
    this.isBulkLoading = false;
    if (this.threadState) {
      this._refreshSummaryAndControls();
    }
  }

  _jumpToQuote(quoteUri) {
    if (!this.threadState) return;
    let row = this.quoteRowMap.get(quoteUri);
    if (!row) {
      // Reveal all quotes and clear restrictive filter if needed so the target quote is reachable
      this.showAllQuotes = true;
      if (this.filter !== 'all' || this.query) {
        this.query = '';
        this.searchInput.value = '';
        this.searchClearBtn.hidden = true;
        this.filter = 'all';
        this._syncFilterButtons();
        this._syncUrlState();
      }
      this._renderDiscussion();
      row = this.quoteRowMap.get(quoteUri);
    }
    if (row?.li) {
      this._setKbFocus(row.li);
      row.li.scrollIntoView({
        behavior: this._prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }

  _collectDirectBranchUris(nodes, out = []) {
    for (const node of nodes || []) {
      if (node.children?.length) {
        out.push(node.post.uri);
        this._collectDirectBranchUris(node.children, out);
      }
    }
    return out;
  }

  _collapseAllDirectBranches() {
    if (!this.threadState?.replyTree?.replies?.length) return;
    const uris = this._collectDirectBranchUris(this.threadState.replyTree.replies);
    for (const uri of uris) {
      this.collapsedBranches.add(uri);
      this.expandedBranches.delete(uri);
    }
    this._renderDiscussion();
  }

  _expandAllDirectBranches() {
    if (!this.threadState?.replyTree?.replies?.length) return;
    const uris = this._collectDirectBranchUris(this.threadState.replyTree.replies);
    for (const uri of uris) {
      this.collapsedBranches.delete(uri);
      this.expandedBranches.add(uri);
      this.expandedSiblings.add(uri);
    }
    this._renderDiscussion();
  }

  _toggleShortcutsPopover(triggerBtn) {
    if (this.shortcutsPopover.hidden) {
      this.shortcutsTriggerEl = triggerBtn || this.shortcutsBtns[0];
      this.shortcutsPopover.hidden = false;
      for (const b of this.shortcutsBtns) b.setAttribute('aria-expanded', 'true');
      this.shortcutsCloseBtn.focus();
    } else {
      this._closeShortcutsPopover(true);
    }
  }

  _closeShortcutsPopover(restoreFocus = true) {
    if (this.shortcutsPopover.hidden) return;
    this.shortcutsPopover.hidden = true;
    for (const b of this.shortcutsBtns) b.setAttribute('aria-expanded', 'false');
    if (restoreFocus && this.shortcutsTriggerEl) {
      this.shortcutsTriggerEl.focus();
    }
  }

  _getVisibleTopLevelItems() {
    if (this.workspace.hidden) return [];
    const candidates = [
      this.rootArticle,
      ...this.repliesList.querySelectorAll(':scope > .reply-list > .reply-item > .reply-card'),
      ...this.quotesList.querySelectorAll(':scope > .quote-entry'),
    ];
    return candidates.filter((el) => el && el.offsetParent !== null);
  }

  _setKbFocus(el) {
    this._clearKbFocus();
    if (!el) return;
    this.kbFocusedEl = el;
    el.classList.add('is-kb-focused');
    el.focus({ preventScroll: true });
  }

  _clearKbFocus() {
    if (this.kbFocusedEl) {
      this.kbFocusedEl.classList.remove('is-kb-focused');
      this.kbFocusedEl = null;
    }
  }

  _handleKeydown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const tag = (e.target?.tagName || '').toLowerCase();
    const isEditable =
      tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(e.target?.isContentEditable);

    if (e.key === 'Escape') {
      if (!this.shortcutsPopover.hidden) {
        e.preventDefault();
        this._closeShortcutsPopover(true);
        return;
      }
      if (this.quotesFormulaHelp?.open) {
        e.preventDefault();
        this.quotesFormulaHelp.open = false;
        this.quotesFormulaHelp.querySelector('summary')?.focus();
        return;
      }
      if (document.activeElement === this.searchInput) {
        e.preventDefault();
        if (this.query) {
          this.query = '';
          this.searchInput.value = '';
          this.searchClearBtn.hidden = true;
          this._syncUrlState();
          this._renderDiscussion();
        }
        this.searchInput.blur();
        return;
      }
      if (this.kbFocusedEl) {
        e.preventDefault();
        this._clearKbFocus();
      }
      return;
    }

    if (isEditable) return;

    if (e.key === '?') {
      e.preventDefault();
      this._toggleShortcutsPopover(this.shortcutsBtns.find((b) => b.offsetParent !== null));
      return;
    }

    if (this.workspace.hidden) return;

    if (e.key === '/') {
      e.preventDefault();
      this.searchInput.focus();
      this.searchInput.select();
      return;
    }

    if (e.key === 'j' || e.key === 'k') {
      const items = this._getVisibleTopLevelItems();
      if (!items.length) return;
      e.preventDefault();
      const idx = this.kbFocusedEl ? items.indexOf(this.kbFocusedEl) : -1;
      let nextIdx;
      if (e.key === 'j') {
        nextIdx = idx < 0 ? 0 : Math.min(items.length - 1, idx + 1);
      } else {
        nextIdx = idx <= 0 ? 0 : idx - 1;
      }
      const next = items[nextIdx];
      this._setKbFocus(next);
      next.scrollIntoView({
        behavior: this._prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'nearest',
      });
      return;
    }

    if (e.key === 'Enter' && this.kbFocusedEl && e.target === this.kbFocusedEl) {
      const quoteToggle = this.kbFocusedEl.querySelector(':scope > .quote-main > .post-foot > [data-quote-toggle]');
      if (quoteToggle) {
        e.preventDefault();
        quoteToggle.click();
        return;
      }
      const replyToggle = this.kbFocusedEl.querySelector(':scope > .post-foot > [data-branch-toggle]');
      if (replyToggle) {
        e.preventDefault();
        replyToggle.click();
        return;
      }
    }

    if (e.key === 'o' && this.kbFocusedEl) {
      const url = this.kbFocusedEl.getAttribute('data-post-url');
      if (url) {
        e.preventDefault();
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    if (e.key === 'c') {
      e.preventDefault();
      this._collapseAllDirectBranches();
      return;
    }

    if (e.key === 'e') {
      e.preventDefault();
      this._expandAllDirectBranches();
    }
  }

  _scheduleScrollUpdate() {
    if (this.scrollRaf) return;
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = 0;
      this._updateReadingProgress();
      this._updateActiveSectionMarker();
    });
  }

  _updateReadingProgress() {
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
    const transform = `scaleX(${ratio.toFixed(4)})`;
    for (const fill of this.progressFills) {
      fill.style.transform = transform;
    }
  }

  _updateActiveSectionMarker() {
    if (this.workspace.hidden) return;
    const sectionIds = ['section-original', 'section-summary', 'section-replies', 'section-quotes'];
    const threshold = window.innerWidth <= 920 ? 90 : 156;
    let activeId = sectionIds[0];

    for (const id of sectionIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (el.getBoundingClientRect().top <= threshold) {
        activeId = id;
      }
    }

    for (const link of this.railLinks) {
      link.classList.toggle('is-active', link.getAttribute('data-section-link') === activeId);
    }

    const mobileActive = activeId === 'section-summary' ? 'section-original' : activeId;
    for (const link of this.mobileJumpLinks) {
      link.classList.toggle('is-active', link.getAttribute('data-jump-target') === mobileActive);
    }
  }
}

new ThreadlineApp();
