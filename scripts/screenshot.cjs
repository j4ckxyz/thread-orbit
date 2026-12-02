'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require('playwright-core');

const BASE_URL = process.env.THREADLINE_URL || 'http://127.0.0.1:4173';
const CHROME_PATH = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'screenshots');

const EXAMPLE_1 =
  'https://bsky.app/profile/atmospheregroups.org/post/3n3my6azrwc2b';
const EXAMPLE_2 =
  'https://bsky.app/profile/bsky.app/post/3n25midjy722x';

function parseColor(str) {
  const s = String(str || '').trim();
  const hex = s.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    return [
      parseInt(hex[1].slice(0, 2), 16),
      parseInt(hex[1].slice(2, 4), 16),
      parseInt(hex[1].slice(4, 6), 16),
    ];
  }
  const rgb = s.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function luminance([r, g, b]) {
  const lin = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(aStr, bStr) {
  const a = parseColor(aStr);
  const b = parseColor(bStr);
  if (!a || !b) return 0;
  const la = luminance(a);
  const lb = luminance(b);
  return Number(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2));
}

function measureAssetSizes() {
  const files = [
    'styles.css',
    'js/parser.js',
    'js/api.js',
    'js/render-ui.js',
    'js/app.js',
  ];
  let rawBytes = 0;
  let gzipBytes = 0;
  const breakdown = {};
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(ROOT_DIR, rel));
    const gz = zlib.gzipSync(buf, { level: 9 });
    rawBytes += buf.length;
    gzipBytes += gz.length;
    breakdown[rel] = { rawBytes: buf.length, gzipBytes: gz.length };
  }
  return {
    rawBytes,
    gzipBytes,
    rawKB: Number((rawBytes / 1024).toFixed(1)),
    gzipKB: Number((gzipBytes / 1024).toFixed(1)),
    breakdown,
  };
}

async function waitForThreadLoaded(page) {
  await page.waitForFunction(() => {
    const st = window.__threadline?.getState?.();
    return Boolean(st?.thread?.root && !st.thread.quotesPending);
  }, { timeout: 20_000 });
  await page.evaluate(() => document.fonts?.ready);
}

async function measureThemeContrast(page) {
  const tokens = await page.evaluate(() => {
    const cs = window.getComputedStyle(document.documentElement);
    const get = (k) => cs.getPropertyValue(k).trim();
    return {
      page: get('--bg-page'),
      surface: get('--bg-surface'),
      well: get('--bg-well'),
      inkPrimary: get('--ink-primary'),
      inkSecondary: get('--ink-secondary'),
      inkMuted: get('--ink-muted'),
      accent: get('--accent'),
      accentSoft: get('--accent-soft'),
      pine: get('--reply-pine'),
      sienna: get('--quote-sienna'),
    };
  });
  return {
    tokens,
    ratios: {
      primaryOnPage: contrastRatio(tokens.inkPrimary, tokens.page),
      primaryOnSurface: contrastRatio(tokens.inkPrimary, tokens.surface),
      secondaryOnPage: contrastRatio(tokens.inkSecondary, tokens.page),
      secondaryOnSurface: contrastRatio(tokens.inkSecondary, tokens.surface),
      secondaryOnWell: contrastRatio(tokens.inkSecondary, tokens.well),
      mutedOnPage: contrastRatio(tokens.inkMuted, tokens.page),
      accentOnPage: contrastRatio(tokens.accent, tokens.page),
      accentOnAccentSoft: contrastRatio(tokens.accent, tokens.accentSoft),
      pineOnPage: contrastRatio(tokens.pine, tokens.page),
      siennaOnPage: contrastRatio(tokens.sienna, tokens.page),
    },
  };
}

function attachNetworkTracker(page) {
  const requests = [];
  const failed = [];
  const consoleErrors = [];
  const pageErrors = [];

  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('public.api.bsky.app')) {
      requests.push(url);
    }
  });
  page.on('requestfailed', (req) => {
    // Ignore intentional aborts
    const errText = req.failure()?.errorText || '';
    if (errText.includes('ERR_ABORTED')) return;
    failed.push({ url: req.url(), error: errText });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  return {
    requests,
    failed,
    consoleErrors,
    pageErrors,
    clearRequests: () => { requests.length = 0; },
  };
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const assets = measureAssetSizes();
  const report = {
    assets,
    contrast: {},
    example1: {},
    example2: {},
    mobile: {},
    keyboard: {},
    errors: { console: [], page: [], failedRequests: [] },
  };

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    // ---------------------------------------------------------
    // 1. Example 1 (Desktop 1440x900) - cold load, quote expand, bulk load, search, sort/filter, URL reload, cache hit
    // ---------------------------------------------------------
    const ctx1 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: 'light',
    });
    const page1 = await ctx1.newPage();
    const net1 = attachNetworkTracker(page1);

    await page1.goto(`${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_1)}`, { waitUntil: 'domcontentloaded' });
    await waitForThreadLoaded(page1);

    const ex1InitialRequests = [...net1.requests];
    const ex1State = await page1.evaluate(() => {
      const st = window.__threadline.getState();
      const rootText = document.querySelector('.root-prose')?.textContent || '';
      const emptyRepliesText = document.querySelector('#replies-list .section-empty')?.textContent || '';
      const renderedQuotes = document.querySelectorAll('#quotes-list > .quote-entry').length;
      const summaryText = document.querySelector('#summary-content')?.textContent || '';
      const overflow = document.documentElement.scrollWidth > window.innerWidth;
      return {
        perf: st.perf,
        directCount: st.thread.replyTree.replies.length,
        quoteCount: st.thread.quotes.length,
        renderedQuotes,
        rootTextLen: rootText.length,
        emptyRepliesText,
        summaryText,
        overflow,
      };
    });

    report.contrast.light = await measureThemeContrast(page1);
    await page1.click('#theme-toggle');
    report.contrast.dark = await measureThemeContrast(page1);
    await page1.click('#theme-toggle'); // back to light

    // Verify 0 quote-reply requests on initial load (only 1 getPostThread for root)
    const initialThreadReqs = ex1InitialRequests.filter((u) => u.includes('getPostThread'));
    const initialQuotesReqs = ex1InitialRequests.filter((u) => u.includes('getQuotes'));

    // Expand @divy.zone quote
    const divyEntry = page1.locator('#quotes-list .quote-entry').filter({
      has: page1.locator('.post-handle', { hasText: /^@divy\.zone$/ }),
    }).first();
    const divyToggle = divyEntry.locator('[data-quote-toggle]');
    const divyCollapsedLabel = (await divyToggle.textContent() || '').trim();
    await divyToggle.scrollIntoViewIfNeeded();
    await page1.waitForTimeout(100);
    const scrollBeforeExpand = await page1.evaluate(() => window.scrollY);
    net1.clearRequests();
    await divyToggle.click();

    await page1.waitForFunction(() => {
      const entries = Array.from(document.querySelectorAll('#quotes-list .quote-entry'));
      const divy = entries.find((e) => e.querySelector('.post-handle')?.textContent?.trim() === '@divy.zone');
      if (!divy) return false;
      const well = divy.querySelector('.quote-replies-well');
      return well && !well.hidden && well.querySelectorAll('.reply-item').length > 0;
    }, { timeout: 15_000 });

    const divyExpandRequests = [...net1.requests];
    const scrollAfterExpand = await page1.evaluate(() => window.scrollY);
    const divyAudit = await page1.evaluate(() => {
      const st = window.__threadline.getState();
      const divyState = st.thread.quotes.find((q) => q.post.author.handle === 'divy.zone');
      const divyDirectReported = divyState?.post?.counts?.replies || 0;
      const divyDirectLoaded = divyState?.replyTree?.replies?.length || 0;
      const divyTotalLoaded = divyState?.replyTree?.loadedCount || 0;
      const divyNestedLoaded = Math.max(0, divyTotalLoaded - divyDirectLoaded);
      const entries = Array.from(document.querySelectorAll('#quotes-list .quote-entry'));
      const divy = entries.find((e) => e.querySelector('.post-handle')?.textContent?.trim() === '@divy.zone');
      if (!divy) return null;
      const well = divy.querySelector('.quote-replies-well');
      const header = well?.querySelector('.quote-replies-header > span')?.textContent?.trim() || '';
      const headerButtons = well ? well.querySelectorAll('.quote-replies-header button').length : 0;
      const footerHideButtons = well
        ? Array.from(well.querySelectorAll('.quote-replies-footer button')).filter(
            (b) => (b.textContent || '').trim() === 'Hide replies',
          ).length
        : 0;
      const toggleExpanded = divy.querySelector('[data-quote-toggle]')?.textContent?.trim() || '';
      const firstNestedToggle = well?.querySelector('[data-branch-toggle]')?.textContent?.trim() || '';
      const wellText = well?.textContent || '';
      const pageBodyText = document.body.textContent || '';
      const nonRootOpenOnBsky = Array.from(document.querySelectorAll('#replies-list a, #quotes-list a'))
        .filter((a) => (a.textContent || '').includes('Open on Bluesky')).length;
      const quoteStatsInEntries = Array.from(document.querySelectorAll('#quotes-list .quote-main > .post-foot .post-stat'))
        .filter((el) => /\bquotes?\b/i.test(el.textContent || '')).length;
      const quoteStatsInReplies = Array.from(document.querySelectorAll('.reply-node .post-foot .post-stat, .reply-card .post-foot .post-stat'))
        .filter((el) => /\b(quotes?|reposts?)\b/i.test(el.textContent || '')).length;
      const nestedNode = well?.querySelector('.reply-node');
      const nestedByline = nestedNode
        ? {
            avatarW: Math.round(nestedNode.querySelector('.post-avatar')?.getBoundingClientRect().width || 0),
            namePx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-display-name')).fontSize),
            handlePx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-handle')).fontSize),
            timePx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-time-link')).fontSize),
            bodyPx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-prose')).fontSize),
            timeLinkSvgCount: nestedNode.querySelectorAll('.post-time-link svg').length,
          }
        : null;
      const inlineLoadBtnText =
        document.querySelector('#toolbar-status [data-inline-load-quote-replies]')?.textContent?.trim() || '';
      const bulkBtnText = document.getElementById('load-all-replies-btn')?.textContent?.trim() || '';
      const bulkBtnAria = document.getElementById('load-all-replies-btn')?.getAttribute('aria-label') || '';
      const ariaMismatches = Array.from(document.querySelectorAll('[aria-expanded]'))
        .filter((el) => !el.id.startsWith('shortcuts-btn'))
        .map((el) => ({
          text: (el.textContent || '').trim(),
          ariaLabel: el.getAttribute('aria-label'),
        }))
        .filter((item) => item.ariaLabel && item.ariaLabel !== item.text);
      return {
        divyDirectReported,
        divyDirectLoaded,
        divyNestedLoaded,
        divyTotalLoaded,
        replyItems: well ? well.querySelectorAll('.reply-item').length : 0,
        header,
        headerButtons,
        footerHideButtons,
        toggleExpanded,
        firstNestedToggle,
        quoteStatsInEntries,
        quoteStatsInReplies,
        nestedByline,
        inlineLoadBtnText,
        bulkBtnText,
        bulkBtnAria,
        hasScoreAnywhere: /\bScore\s+\d/i.test(pageBodyText),
        hasUniqueAuthors: /unique authors/i.test(pageBodyText),
        nonRootOpenOnBsky,
        ariaMismatches,
        hasContradictoryCountInWell: /\b1 reply\b/i.test(wellText),
      };
    });

    // Toggle first nested branch to confirm collapsed wording ("3 nested replies"), then re-expand for screenshot
    const firstNestedBtn = divyEntry.locator('.quote-replies-well [data-branch-toggle]').first();
    await firstNestedBtn.click();
    await page1.waitForTimeout(80);
    const divyNestedCollapsedLabel = (await firstNestedBtn.textContent() || '').trim();
    await firstNestedBtn.click();
    await page1.waitForTimeout(80);

    // Capture screenshots/quote-replies.png showing @divy.zone expanded inline cleanly below sticky toolbar
    await page1.evaluate(() => {
      const entries = Array.from(document.querySelectorAll('#quotes-list .quote-entry'));
      const divy = entries.find((e) => e.querySelector('.post-handle')?.textContent?.trim() === '@divy.zone');
      if (divy) {
        const topbarH = document.getElementById('topbar')?.getBoundingClientRect().height || 52;
        const toolbarH = document.getElementById('discussion-toolbar')?.getBoundingClientRect().height || 80;
        const y = divy.getBoundingClientRect().top + window.scrollY - (topbarH + toolbarH + 4);
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
      }
    });
    await page1.waitForTimeout(150);
    await page1.screenshot({ path: path.join(OUT_DIR, 'quote-replies.png') });

    // Collapse & re-expand @divy.zone -> must make ZERO network requests
    net1.clearRequests();
    await divyToggle.click();
    await page1.waitForTimeout(80);
    await divyToggle.click();
    await page1.waitForTimeout(150);
    const divyReexpandRequests = [...net1.requests];

    // Test "Load all quote replies" on Example 1
    const loadAllBtn = page1.locator('#load-all-replies-btn');
    await loadAllBtn.scrollIntoViewIfNeeded();
    await page1.evaluate(() => window.scrollBy(0, -140));
    let sawProgress = false;
    await loadAllBtn.click();

    const progressObserved = await page1.evaluate(async () => {
      const txt = document.getElementById('bulk-progress-text')?.textContent || '';
      return txt;
    });
    if (progressObserved.includes('Loading quote replies')) sawProgress = true;

    await page1.waitForFunction(() => {
      const note = document.getElementById('all-replies-loaded-note');
      return note && !note.hidden;
    }, { timeout: 30_000 });

    const allLoadedNoteText = await page1.locator('#all-replies-loaded-note').textContent();

    // Verify search panel on @divy.zone shows "1 matching reply of 5 in this thread"
    await page1.fill('#search-input', 'freestanding');
    await page1.waitForTimeout(250);
    const divySearchPanelHeader = await page1.evaluate(() => {
      const entries = Array.from(document.querySelectorAll('#quotes-list .quote-entry'));
      const divy = entries.find((e) => e.querySelector('.post-handle')?.textContent?.trim() === '@divy.zone');
      return divy?.querySelector('.quote-replies-header > span')?.textContent?.trim() || '';
    });

    // Search "Looking" on Example 1 to verify search status sentence, section header, and "Matched in a reply by ..." context
    const searchProbe = { word: 'Looking' };
    await page1.fill('#search-input', searchProbe.word);
    await page1.waitForTimeout(350);
    const searchReplyResult = await page1.evaluate(() => ({
      status: document.getElementById('toolbar-status')?.textContent?.trim() || '',
      quotesHeadingCount: document.getElementById('quotes-heading-count')?.textContent?.trim() || '',
      wellHeaders: Array.from(document.querySelectorAll('.quote-replies-header > span')).map((el) => el.textContent.trim()),
      wellHeaderButtons: document.querySelectorAll('.quote-replies-header button').length,
      matchContexts: Array.from(document.querySelectorAll('.search-match-context')).map((el) => el.textContent.trim()),
      markCount: document.querySelectorAll('mark').length,
      wellMarkCount: document.querySelectorAll('.quote-replies-well mark').length,
      url: window.location.search,
    }));

    // Capture screenshots/search.png scrolled to show sticky search/filter toolbar + context line + <mark> highlights
    await page1.click('.filter-btn[data-filter="with-replies"]');
    await page1.waitForTimeout(200);
    const searchFilteredStatus = await page1.evaluate(() => ({
      status: document.getElementById('toolbar-status')?.textContent || '',
      matchContexts: Array.from(document.querySelectorAll('.search-match-context')).map((el) => el.textContent.trim()),
    }));
    await page1.evaluate(() => {
      const sec = document.getElementById('section-quotes');
      if (sec) {
        const topbarH = document.getElementById('topbar')?.getBoundingClientRect().height || 52;
        const toolbarH = document.getElementById('discussion-toolbar')?.getBoundingClientRect().height || 80;
        const y = sec.getBoundingClientRect().top + window.scrollY - (topbarH + toolbarH + 4);
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
      }
    });
    await page1.waitForTimeout(150);
    await page1.screenshot({ path: path.join(OUT_DIR, 'search.png') });

    const bulkWrapVisibleAfterDone = await page1.evaluate(() => {
      const el = document.getElementById('bulk-progress-wrap');
      return el ? window.getComputedStyle(el).display !== 'none' : false;
    });

    // Test sort & filter + URL state reload restoration
    await page1.selectOption('#sort-select', 'replied');
    await page1.waitForTimeout(300);
    const urlBeforeReload = await page1.evaluate(() => window.location.href);
    const firstQuoteBeforeReload = await page1.evaluate(
      () => document.querySelector('#quotes-list .quote-entry .post-handle')?.textContent || '',
    );

    await page1.goto(urlBeforeReload, { waitUntil: 'domcontentloaded' });
    await waitForThreadLoaded(page1);
    const restoredState = await page1.evaluate(() => ({
      query: document.getElementById('search-input')?.value,
      sort: document.getElementById('sort-select')?.value,
      filter: document.querySelector('.filter-btn.is-active')?.getAttribute('data-filter'),
      firstQuote: document.querySelector('#quotes-list .quote-entry .post-handle')?.textContent || '',
      fromCache: window.__threadline.getState().perf?.fromCache,
      cacheMs: window.__threadline.getState().perf?.totalMs,
    }));

    // Keyboard shortcuts check
    await page1.goto(`${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_1)}`, { waitUntil: 'domcontentloaded' });
    await waitForThreadLoaded(page1);
    const cacheHitPerf = await page1.evaluate(() => window.__threadline.getState().perf);

    await page1.keyboard.press('?');
    const popoverOpened = await page1.evaluate(() => !document.getElementById('shortcuts-popover').hidden);
    await page1.keyboard.press('Escape');
    const popoverClosed = await page1.evaluate(() => document.getElementById('shortcuts-popover').hidden);
    await page1.keyboard.press('j');
    await page1.keyboard.press('j');
    const kbFocusedItem = await page1.evaluate(() => document.activeElement?.getAttribute('data-kb-item') || '');
    await page1.keyboard.press('/');
    const searchFocused = await page1.evaluate(() => document.activeElement?.id === 'search-input');
    await page1.keyboard.press('Escape');

    // Keyboard check for engagement formula disclosure (<details>)
    await page1.focus('#quotes-formula-help > summary');
    const formulaFocused = await page1.evaluate(
      () => document.activeElement === document.querySelector('#quotes-formula-help > summary'),
    );
    await page1.keyboard.press('Enter');
    await page1.waitForTimeout(60);
    const formulaOpenedByKey = await page1.evaluate(() => ({
      open: Boolean(document.getElementById('quotes-formula-help')?.open),
      text: document.querySelector('#quotes-formula-help .formula-note')?.textContent?.trim() || '',
    }));
    await page1.keyboard.press('Escape');
    await page1.waitForTimeout(60);
    const formulaClosedByEsc = await page1.evaluate(
      () => !document.getElementById('quotes-formula-help')?.open,
    );

    report.example1 = {
      ...ex1State,
      initialThreadRequests: initialThreadReqs.length,
      initialQuotesRequests: initialQuotesReqs.length,
      divyCollapsedLabel,
      divyNestedCollapsedLabel,
      divyAudit,
      divyExpandRequestCount: divyExpandRequests.length,
      divyScrollDelta: Math.abs(scrollAfterExpand - scrollBeforeExpand),
      divyReexpandRequestCount: divyReexpandRequests.length,
      sawProgress,
      progressObserved,
      allLoadedNoteText,
      bulkWrapVisibleAfterDone,
      divySearchPanelHeader,
      searchProbe,
      searchReplyResult,
      searchFilteredStatus,
      firstQuoteBeforeReload,
      restoredState,
      cacheHitPerf,
    };

    report.keyboard = {
      popoverOpened,
      popoverClosed,
      kbFocusedItem,
      searchFocused,
      formulaFocused,
      formulaOpenedByKey,
      formulaClosedByEsc,
    };
    report.errors.console.push(...net1.consoleErrors);
    report.errors.page.push(...net1.pageErrors);
    report.errors.failedRequests.push(...net1.failed);
    await ctx1.close();

    // ---------------------------------------------------------
    // 2. Example 2 (Desktop 1440x900) - first paint 20/25, Show all 81/27, Load all replies, desktop.png
    // ---------------------------------------------------------
    const ctx2 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: 'light',
    });
    const page2 = await ctx2.newPage();
    const net2 = attachNetworkTracker(page2);

    await page2.goto(`${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_2)}`, { waitUntil: 'domcontentloaded' });
    await waitForThreadLoaded(page2);

    const ex2InitialThreadReqs = net2.requests.filter((u) => u.includes('getPostThread')).length;
    const ex2FirstPaint = await page2.evaluate(() => {
      const st = window.__threadline.getState();
      const topReplies = document.querySelectorAll('#replies-list > .reply-list > .reply-item').length;
      const topQuotes = document.querySelectorAll('#quotes-list > .quote-entry').length;
      const repliesHeadingCount = document.getElementById('replies-heading-count')?.textContent?.trim() || '';
      const quotesHeadingCount = document.getElementById('quotes-heading-count')?.textContent?.trim() || '';
      const railQuotesCount = document.getElementById('rail-quotes-count')?.textContent?.trim() || '';
      const overflow = document.documentElement.scrollWidth > window.innerWidth;
      return {
        perf: st.perf,
        repliesHeadingCount,
        quotesHeadingCount,
        railQuotesCount,
        totalDirectLoaded: st.thread.replyTree.replies.length,
        totalNestedLoaded: st.thread.replyTree.loadedCount - st.thread.replyTree.replies.length,
        totalQuotes: st.thread.quotes.length,
        firstPaintReplies: topReplies,
        firstPaintQuotes: topQuotes,
        overflow,
      };
    });

    // Capture screenshots/desktop.png on Example 2 (rich full dossier view)
    await page2.evaluate(() => window.scrollTo(0, 0));
    await page2.waitForTimeout(150);
    await page2.screenshot({ path: path.join(OUT_DIR, 'desktop.png') });

    // Click "Show all N direct replies" and "Show all N quote posts"
    const showAllRepliesBtn = page2.locator('#replies-footer .show-all-btn');
    await showAllRepliesBtn.click();
    await page2.waitForTimeout(100);
    const afterShowAllReplies = await page2.evaluate(() => {
      const items = Array.from(document.querySelectorAll('#replies-list > .reply-list > .reply-item'));
      // Verify newly revealed replies (index >= 20) have children collapsed
      const beyond20Expanded = items.slice(20).filter((li) => li.querySelector(':scope > .reply-list-nested')).length;
      return { count: items.length, beyond20Expanded };
    });

    const showAllQuotesBtn = page2.locator('#quotes-footer .show-all-btn');
    await showAllQuotesBtn.click();
    await page2.waitForTimeout(100);
    const afterShowAllQuotes = await page2.evaluate(
      () => document.querySelectorAll('#quotes-list > .quote-entry').length,
    );

    // Load all replies on Example 2
    const loadAllEx2 = page2.locator('#load-all-replies-btn');
    await loadAllEx2.scrollIntoViewIfNeeded();
    await page2.evaluate(() => window.scrollBy(0, -140));
    const scrollBeforeBulk = await page2.evaluate(() => window.scrollY);
    await loadAllEx2.click();
    await page2.waitForFunction(() => {
      const note = document.getElementById('all-replies-loaded-note');
      return note && !note.hidden;
    }, { timeout: 45_000 });
    const scrollAfterBulk = await page2.evaluate(() => window.scrollY);
    const expandedWellsEx2 = await page2.evaluate(
      () => document.querySelectorAll('#quotes-list .quote-replies-well:not([hidden])').length,
    );

    // Test reading progress bar moves when scrolled
    await page2.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await page2.waitForTimeout(100);
    const progressTransform = await page2.evaluate(
      () => document.querySelector('.reading-progress-desktop [data-progress-fill]')?.style.transform || '',
    );

    report.example2 = {
      ...ex2FirstPaint,
      initialThreadRequests: ex2InitialThreadReqs,
      afterShowAllReplies,
      afterShowAllQuotes,
      expandedWellsEx2,
      bulkScrollDelta: Math.abs(scrollAfterBulk - scrollBeforeBulk),
      progressTransform,
    };

    report.errors.console.push(...net2.consoleErrors);
    report.errors.page.push(...net2.pageErrors);
    report.errors.failedRequests.push(...net2.failed);
    await ctx2.close();

    // ---------------------------------------------------------
    // 3. Mobile 390x844 (Example 2) - overflow, 44x44 targets, depth 4+, jump strip, mobile.png
    // ---------------------------------------------------------
    const ctxMob = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      colorScheme: 'light',
    });
    const pageMob = await ctxMob.newPage();
    const netMob = attachNetworkTracker(pageMob);

    await pageMob.goto(`${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_2)}`, { waitUntil: 'domcontentloaded' });
    await waitForThreadLoaded(pageMob);

    // Capture screenshots/mobile.png
    await pageMob.evaluate(() => window.scrollTo(0, 0));
    await pageMob.waitForTimeout(150);
    await pageMob.screenshot({ path: path.join(OUT_DIR, 'mobile.png') });

    // Expand all direct replies to test depth 4+ readability on 390px
    await pageMob.click('#expand-all-btn');
    await pageMob.waitForTimeout(150);

    const mobileAudit = await pageMob.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth;
      const scrollWidth = document.documentElement.scrollWidth;
      const innerWidth = window.innerWidth;

      // Check all visible interactive controls >= 44px height (and >= 44px width for buttons/links except inline prose links)
      const controls = Array.from(
        document.querySelectorAll(
          'button, select, input, summary, .mobile-jump-link, .reply-node .post-time-link',
        ),
      ).filter((el) => {
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || el.hidden) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });

      const undersized = controls
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            id: el.id || '',
            cls: el.className || '',
            text: (el.textContent || '').trim().slice(0, 32),
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        })
        .filter((c) => c.h < 44 || c.w < 44);

      const mobileQuotesLink = document.querySelector('.mobile-jump-link[data-jump-target="section-quotes"]');
      const mobileQuotesTitle = mobileQuotesLink?.getAttribute('title') || '';
      const mobileQuotesAria = mobileQuotesLink?.getAttribute('aria-label') || '';

      const nestedNode = document.querySelector('.reply-node');
      const mobileNestedByline = nestedNode
        ? {
            avatarW: Math.round(nestedNode.querySelector('.post-avatar')?.getBoundingClientRect().width || 0),
            namePx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-display-name')).fontSize),
            handlePx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-handle')).fontSize),
            bodyPx: parseFloat(window.getComputedStyle(nestedNode.querySelector('.post-prose')).fontSize),
            timeLinkRect: (() => {
              const r = nestedNode.querySelector('.post-time-link')?.getBoundingClientRect();
              return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
            })(),
          }
        : null;

      const deepReplies = Array.from(document.querySelectorAll('.reply-item[data-depth]'))
        .filter((el) => Number(el.getAttribute('data-depth')) >= 4)
        .map((el) => ({
          depth: Number(el.getAttribute('data-depth')),
          width: Math.round(el.getBoundingClientRect().width),
          hasContext: Boolean(el.querySelector('.reply-context')),
        }));

      return {
        overflow,
        scrollWidth,
        innerWidth,
        mobileQuotesTitle,
        mobileQuotesAria,
        mobileNestedByline,
        totalControlsChecked: controls.length,
        undersized,
        deepReplyCount: deepReplies.length,
        minDeepReplyWidth: deepReplies.length ? Math.min(...deepReplies.map((d) => d.width)) : null,
        depth5HasContext: deepReplies.filter((d) => d.depth >= 5).every((d) => d.hasContext),
      };
    });

    // Test mobile jump strip -> Quotes
    await pageMob.click('.mobile-jump-link[data-jump-target="section-quotes"]');
    await pageMob.waitForFunction(() => {
      const hdr = document.querySelector('#section-quotes .section-header');
      const strip = document.getElementById('mobile-jump-strip');
      if (!hdr || !strip) return false;
      const hr = hdr.getBoundingClientRect();
      const sr = strip.getBoundingClientRect();
      return hr.top >= sr.bottom - 2 && hr.top < 120;
    }, null, { timeout: 5_000 });
    await pageMob.waitForTimeout(200);

    // Test tapping formula disclosure on mobile
    const formulaSummary = pageMob.locator('#quotes-formula-help > summary');
    const formulaBoxBefore = await formulaSummary.boundingBox();
    await formulaSummary.tap();
    await pageMob.waitForTimeout(100);
    const mobileFormulaOpen = await pageMob.evaluate(() => ({
      open: Boolean(document.getElementById('quotes-formula-help')?.open),
      noteText: document.querySelector('#quotes-formula-help .formula-note')?.textContent?.trim() || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    await formulaSummary.tap();
    await pageMob.waitForTimeout(100);

    const mobileQuotesLanding = await pageMob.evaluate(() => {
      const strip = document.getElementById('mobile-jump-strip').getBoundingClientRect();
      const hdr = document.querySelector('#section-quotes .section-header').getBoundingClientRect();
      const quotes = Array.from(document.querySelectorAll('#quotes-list > .quote-entry'));
      const q1 = quotes[0]?.getBoundingClientRect();
      const q2 = quotes[1]?.getBoundingClientRect();
      return {
        scrollY: Math.round(window.scrollY),
        stripBottom: Math.round(strip.bottom),
        headerTop: Math.round(hdr.top),
        headerBottom: Math.round(hdr.bottom),
        firstQuoteTop: q1 ? Math.round(q1.top) : null,
        firstQuoteBottom: q1 ? Math.round(q1.bottom) : null,
        secondQuoteTop: q2 ? Math.round(q2.top) : null,
        secondQuoteBottom: q2 ? Math.round(q2.bottom) : null,
        viewportHeight: window.innerHeight,
      };
    });

    await pageMob.screenshot({ path: path.join(OUT_DIR, 'mobile-quotes.png') });

    report.mobile = {
      ...mobileAudit,
      formulaBoxBefore: formulaBoxBefore
        ? { w: Math.round(formulaBoxBefore.width), h: Math.round(formulaBoxBefore.height) }
        : null,
      mobileFormulaOpen,
      mobileQuotesLanding,
    };

    report.errors.console.push(...netMob.consoleErrors);
    report.errors.page.push(...netMob.pageErrors);
    report.errors.failedRequests.push(...netMob.failed);
    await ctxMob.close();
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify(report, null, 2));

  const failures = [];
  if (report.assets.gzipKB >= 40) failures.push(`Assets gzip too large: ${report.assets.gzipKB} KB`);
  if (report.errors.console.length) failures.push(`Console errors: ${report.errors.console.join('; ')}`);
  if (report.errors.page.length) failures.push(`Page errors: ${report.errors.page.join('; ')}`);
  if (report.errors.failedRequests.length) failures.push(`Failed requests: ${JSON.stringify(report.errors.failedRequests)}`);
  const expectedDivyCollapsed = `${report.example1.divyAudit?.divyDirectReported} ${report.example1.divyAudit?.divyDirectReported === 1 ? 'direct reply' : 'direct replies'}`;
  const expectedDivyHeader = `${report.example1.divyAudit?.divyTotalLoaded} replies to this quote (${report.example1.divyAudit?.divyDirectLoaded} direct, ${report.example1.divyAudit?.divyNestedLoaded} nested)`;
  const expectedDivySearchHeader = `1 matching reply of ${report.example1.divyAudit?.divyTotalLoaded} in this thread`;
  if (report.example1.initialThreadRequests !== 1) failures.push(`Ex1 initial getPostThread count: ${report.example1.initialThreadRequests}`);
  if (report.example1.divyCollapsedLabel !== expectedDivyCollapsed) failures.push(`Ex1 divy collapsed label: ${report.example1.divyCollapsedLabel} (expected ${expectedDivyCollapsed})`);
  if (report.example1.divyAudit?.header !== expectedDivyHeader) failures.push(`Ex1 divy well header: ${report.example1.divyAudit?.header} (expected ${expectedDivyHeader})`);
  if (report.example1.divyAudit?.headerButtons !== 0) failures.push(`Ex1 divy well header still has buttons: ${report.example1.divyAudit?.headerButtons}`);
  if (report.example1.divyAudit?.footerHideButtons !== 1) failures.push(`Ex1 divy well footer hide button count: ${report.example1.divyAudit?.footerHideButtons}`);
  if (report.example1.divyAudit?.quoteStatsInEntries !== 0) failures.push(`Quote stats found in quote entries: ${report.example1.divyAudit?.quoteStatsInEntries}`);
  if (report.example1.divyAudit?.quoteStatsInReplies !== 0) failures.push(`Quote/repost stats found in replies: ${report.example1.divyAudit?.quoteStatsInReplies}`);
  if (report.example1.divyAudit?.nestedByline?.avatarW !== 24) failures.push(`Nested avatar width=${report.example1.divyAudit?.nestedByline?.avatarW}`);
  if (report.example1.divyAudit?.nestedByline?.namePx !== 13) failures.push(`Nested name fontSize=${report.example1.divyAudit?.nestedByline?.namePx}`);
  if (report.example1.divyAudit?.nestedByline?.handlePx !== 12) failures.push(`Nested handle fontSize=${report.example1.divyAudit?.nestedByline?.handlePx}`);
  if (report.example1.divyAudit?.nestedByline?.timePx !== 12) failures.push(`Nested time fontSize=${report.example1.divyAudit?.nestedByline?.timePx}`);
  if (report.example1.divyAudit?.nestedByline?.bodyPx !== 15.5) failures.push(`Nested body fontSize=${report.example1.divyAudit?.nestedByline?.bodyPx}`);
  if (report.example1.divyAudit?.nestedByline?.timeLinkSvgCount !== 0) failures.push(`Nested time link still has SVG icon`);
  if (report.example1.divyAudit?.inlineLoadBtnText !== 'Load all quote replies') failures.push(`Inline load button text: ${report.example1.divyAudit?.inlineLoadBtnText}`);
  if (report.example1.divyAudit?.bulkBtnText !== 'Load all quote replies') failures.push(`Bulk load button text: ${report.example1.divyAudit?.bulkBtnText}`);
  if (!report.example1.divyAudit?.bulkBtnAria?.startsWith('Load all quote replies')) failures.push(`Bulk load button aria-label: ${report.example1.divyAudit?.bulkBtnAria}`);
  if (!report.example1.sawProgress) failures.push(`Bulk load progress did not start with "Loading quote replies": ${report.example1.progressObserved}`);
  if (report.example1.divySearchPanelHeader !== expectedDivySearchHeader) failures.push(`Ex1 divy search panel header: ${report.example1.divySearchPanelHeader} (expected ${expectedDivySearchHeader})`);
  if (!report.keyboard.formulaFocused || !report.keyboard.formulaOpenedByKey?.open || !report.keyboard.formulaClosedByEsc) {
    failures.push(`Desktop keyboard formula disclosure failed: ${JSON.stringify(report.keyboard)}`);
  }
  if (report.example1.searchReplyResult?.status !== '2 quote posts match, including 1 matched in a reply.') failures.push(`Ex1 Looking status: ${report.example1.searchReplyResult?.status}`);
  if (report.example1.searchReplyResult?.quotesHeadingCount !== '2 matching of 21') failures.push(`Ex1 Looking quotes header: ${report.example1.searchReplyResult?.quotesHeadingCount}`);
  if (report.example1.searchReplyResult?.wellHeaderButtons !== 0) failures.push(`Search well header still has buttons`);
  if (report.example1.divyNestedCollapsedLabel !== '3 nested replies') failures.push(`Ex1 divy nested collapsed label: ${report.example1.divyNestedCollapsedLabel}`);
  if (report.example1.divyAudit?.hasScoreAnywhere) failures.push('Score text found in DOM');
  if (report.example1.divyAudit?.hasUniqueAuthors) failures.push('unique authors found in DOM');
  if (report.example1.divyAudit?.nonRootOpenOnBsky > 0) failures.push(`Open on Bluesky found in non-root posts: ${report.example1.divyAudit.nonRootOpenOnBsky}`);
  if (report.example1.divyAudit?.ariaMismatches?.length) failures.push(`aria-expanded label mismatches: ${JSON.stringify(report.example1.divyAudit.ariaMismatches)}`);
  if (report.example1.divyAudit?.hasContradictoryCountInWell) failures.push('Contradictory 1 reply text in divy well');
  if (!report.example1.searchReplyResult?.matchContexts?.some((c) => c.startsWith('Matched in a reply by @'))) {
    failures.push(`Expected "Matched in a reply by @..." context, got: ${JSON.stringify(report.example1.searchReplyResult?.matchContexts)}`);
  }
  if (report.example1.divyExpandRequestCount !== 1) failures.push(`Ex1 divy expand requests: ${report.example1.divyExpandRequestCount}`);
  if (report.example1.divyReexpandRequestCount !== 0) failures.push(`Ex1 divy re-expand requests: ${report.example1.divyReexpandRequestCount}`);
  if (report.example1.overflow) failures.push('Ex1 desktop horizontal overflow');
  if (report.example1.bulkWrapVisibleAfterDone) failures.push('Ex1 bulk progress wrap stayed visible after completion');
  if (report.example2.initialThreadRequests !== 1) failures.push(`Ex2 initial getPostThread count: ${report.example2.initialThreadRequests}`);
  if (report.example2.repliesHeadingCount !== '81 direct, 92 nested') failures.push(`Ex2 repliesHeadingCount=${report.example2.repliesHeadingCount}`);
  if (report.example2.quotesHeadingCount !== '27 available of 28') failures.push(`Ex2 quotesHeadingCount=${report.example2.quotesHeadingCount}`);
  if (report.example2.railQuotesCount !== '27 of 28') failures.push(`Ex2 railQuotesCount=${report.example2.railQuotesCount}`);
  if (report.example2.firstPaintReplies !== 20) failures.push(`Ex2 firstPaintReplies=${report.example2.firstPaintReplies}`);
  if (report.example2.firstPaintQuotes !== 25) failures.push(`Ex2 firstPaintQuotes=${report.example2.firstPaintQuotes}`);
  if (report.example2.afterShowAllReplies.beyond20Expanded !== 0) failures.push('Ex2 replies beyond 20 had expanded children');
  if (report.mobile.overflow) failures.push(`Mobile overflow: ${report.mobile.scrollWidth} > ${report.mobile.innerWidth}`);
  if (report.mobile.mobileQuotesTitle !== '27 of 28 available') failures.push(`Mobile Quotes tab title=${report.mobile.mobileQuotesTitle}`);
  if (report.mobile.undersized.length) failures.push(`Mobile undersized controls: ${JSON.stringify(report.mobile.undersized)}`);
  if (!report.mobile.mobileFormulaOpen?.open) failures.push('Mobile formula disclosure did not open on tap');
  if (report.mobile.mobileFormulaOpen?.noteText !== 'Engagement = likes + 2×reposts + 3×replies + 2×quotes') {
    failures.push(`Mobile formula note text=${report.mobile.mobileFormulaOpen?.noteText}`);
  }
  if (report.mobile.mobileFormulaOpen?.overflow) failures.push('Mobile horizontal overflow when formula open');
  if (!report.mobile.formulaBoxBefore || report.mobile.formulaBoxBefore.h < 44 || report.mobile.formulaBoxBefore.w < 44) {
    failures.push(`Mobile formula summary too small: ${JSON.stringify(report.mobile.formulaBoxBefore)}`);
  }
  if (report.mobile.mobileQuotesLanding.headerTop < report.mobile.mobileQuotesLanding.stripBottom) {
    failures.push(`Mobile Quotes header obscured by jump strip: headerTop=${report.mobile.mobileQuotesLanding.headerTop} < stripBottom=${report.mobile.mobileQuotesLanding.stripBottom}`);
  }
  if (report.mobile.mobileQuotesLanding.firstQuoteTop < report.mobile.mobileQuotesLanding.headerBottom) {
    failures.push(`Mobile first quote obscured by header: firstQuoteTop=${report.mobile.mobileQuotesLanding.firstQuoteTop} < headerBottom=${report.mobile.mobileQuotesLanding.headerBottom}`);
  }

  if (failures.length) {
    console.error('\nVerification failures:\n - ' + failures.join('\n - '));
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
