'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const BASE_URL = process.env.ORBIT_URL || 'http://127.0.0.1:4173';
const CHROME_PATH = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const OUT_DIR = path.resolve(__dirname, '..', 'screenshots');
const EXTRA_DIR = process.env.ORBIT_EXTRA_SCREENSHOTS || '';

const EXAMPLE_1 =
  'https://bsky.app/profile/atmospheregroups.org/post/3n3my6azrwc2b';
const EXAMPLE_2 =
  'https://bsky.app/profile/bsky.app/post/3n25midjy722x';

function checkLabelOverlaps(boxes) {
  const overlaps = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const hit = !(
        a.right <= b.left + 0.5 ||
        b.right <= a.left + 0.5 ||
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5
      );
      if (hit) {
        overlaps.push({ a: a.handle, b: b.handle, aBox: a, bBox: b });
      }
    }
  }
  return overlaps;
}

async function collectVisibleLabelBoxes(page) {
  return page.evaluate(() => {
    const els = Array.from(
      document.querySelectorAll('.quote-label-group[data-label-visible="true"]'),
    );
    return els.map((g) => {
      const pill = g.querySelector('.quote-label-pill');
      const handle = g.querySelector('.quote-label-handle')?.textContent || '';
      const r = (pill || g).getBoundingClientRect();
      return {
        handle,
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    });
  });
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (EXTRA_DIR) fs.mkdirSync(EXTRA_DIR, { recursive: true });

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const summary = {
    landingNoAutoFetch: false,
    example1: {},
    example1Cache: {},
    inspector: {},
    mobile: {},
    example2: {},
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
  };

  function attachErrorListeners(page, label) {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        summary.consoleErrors.push(`[${label}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      summary.pageErrors.push(`[${label}] ${err.message}`);
    });
    page.on('requestfailed', (req) => {
      summary.failedRequests.push(
        `[${label}] ${req.url()} (${req.failure()?.errorText || 'failed'})`,
      );
    });
  }

  try {
    // 1. Landing state check (no auto-fetch on bare URL)
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      attachErrorListeners(page, 'landing');
      let apiHits = 0;
      page.on('request', (req) => {
        if (req.url().includes('public.api.bsky.app')) apiHits += 1;
      });
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      const prefilled = await page.inputValue('#post-url-input');
      const overlayVisible = await page.isVisible('#landing-overlay');
      summary.landingNoAutoFetch =
        apiHits === 0 && prefilled === EXAMPLE_1 && overlayVisible;
      if (EXTRA_DIR) {
        await page.screenshot({ path: path.join(EXTRA_DIR, 'landing.png') });
      }
      await ctx.close();
    }

    // 2. Example 1 — Cold load, desktop screenshot, cache reload, inspector screenshot
    {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
      });
      const page = await ctx.newPage();
      attachErrorListeners(page, 'example1');

      const target1 = `${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_1)}`;
      await page.goto(target1, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.fromCache === false && window.__orbitPerf.totalMs > 0,
        { timeout: 20_000 },
      );
      // Wait for fonts, avatars, and entrance animation to settle
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(950);

      const ex1Data = await page.evaluate(() => {
        const quoteNodes = Array.from(document.querySelectorAll('.quote-node'));
        const scores = quoteNodes.map((n) => Number(n.getAttribute('data-score')));
        const ledgerRows = document.querySelectorAll('.ledger-row').length;
        const centreVisible = Boolean(document.querySelector('[data-role="centre-post"]'));
        const haloLabel =
          document.querySelector('[data-role="inner-halo-label"] text')?.textContent || '';
        const replyDots = document.querySelectorAll('.reply-node').length;
        return {
          quoteCount: quoteNodes.length,
          scores,
          ledgerRows,
          centreVisible,
          haloLabel,
          replyDots,
          perf: window.__orbitPerf,
        };
      });

      const ex1Boxes = await collectVisibleLabelBoxes(page);
      const ex1Overlaps = checkLabelOverlaps(ex1Boxes);

      summary.example1 = {
        ...ex1Data,
        visibleLabels: ex1Boxes.length,
        labelOverlaps: ex1Overlaps.length,
        overlapPairs: ex1Overlaps.map((o) => `${o.a} <-> ${o.b}`),
      };

      await page.screenshot({ path: path.join(OUT_DIR, 'desktop.png') });

      // 3. Open inspector on divy.zone quote (has replies)
      const divyIdx = await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('.quote-node'));
        return nodes.findIndex((n) => n.getAttribute('data-handle') === 'divy.zone');
      });
      if (divyIdx < 0) {
        throw new Error('Could not find divy.zone quote node in Example 1');
      }
      await page.click(`.ledger-row[data-quote-index="${divyIdx}"]`);
      await page.waitForSelector('#inspector-panel:not([hidden])');
      await page.waitForSelector('#inspector-body .reply-item');
      await page.waitForTimeout(300);

      summary.inspector = await page.evaluate(() => ({
        handle: document.querySelector('.insp-handle')?.textContent || '',
        replyItems: document.querySelectorAll('#inspector-body .reply-item').length,
        scoreTotal: document.querySelector('.breakdown-total')?.textContent || '',
        hasCanonicalLink: Boolean(
          document.querySelector('#inspector-body a.external-link[href*="bsky.app"]'),
        ),
      }));

      await page.screenshot({ path: path.join(OUT_DIR, 'inspector.png') });

      // 4. Reload Example 1 from localStorage cache to measure cache-hit speed
      await page.goto(target1, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.fromCache === true,
        { timeout: 10_000 },
      );
      summary.example1Cache = await page.evaluate(() => window.__orbitPerf);

      // Optional dark-mode visual verification in a fresh dark context
      if (EXTRA_DIR) {
        const darkCtx = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: 'dark',
        });
        const darkPage = await darkCtx.newPage();
        attachErrorListeners(darkPage, 'dark');
        await darkPage.goto(target1, { waitUntil: 'domcontentloaded' });
        await darkPage.waitForFunction(
          () => window.__orbitPerf && window.__orbitPerf.totalMs > 0,
          { timeout: 20_000 },
        );
        await darkPage.evaluate(() => document.fonts.ready);
        await darkPage.waitForTimeout(900);
        await darkPage.screenshot({ path: path.join(EXTRA_DIR, 'desktop-dark.png') });
        await darkCtx.close();
      }

      await ctx.close();
    }

    // 5. Mobile screenshot (390x844, Example 1 loaded)
    {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
      });
      const page = await ctx.newPage();
      attachErrorListeners(page, 'mobile');

      const target1 = `${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_1)}`;
      await page.goto(target1, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.totalMs > 0,
        { timeout: 20_000 },
      );
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);

      summary.mobile = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        quoteNodes: document.querySelectorAll('.quote-node').length,
        ledgerRows: document.querySelectorAll('.ledger-row').length,
      }));

      await page.screenshot({ path: path.join(OUT_DIR, 'mobile.png') });
      await ctx.close();
    }

    // 6. Example 2 — Replies + 28 quotes cold load and zero-overlap assertion
    {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
      });
      const page = await ctx.newPage();
      attachErrorListeners(page, 'example2');

      const target2 = `${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_2)}`;
      await page.goto(target2, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.fromCache === false && window.__orbitPerf.totalMs > 0,
        { timeout: 25_000 },
      );
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(950);

      const ex2Data = await page.evaluate(() => {
        const quoteNodes = Array.from(document.querySelectorAll('.quote-node'));
        const scores = quoteNodes.map((n) => Number(n.getAttribute('data-score')));
        const sortedAsc = scores.every((s, i) => i === 0 || s >= scores[i - 1]);
        const replyDots = document.querySelectorAll('.reply-node').length;
        const haloLabel =
          document.querySelector('[data-role="inner-halo-label"] text')?.textContent || '';
        const ledgerNotice =
          document.getElementById('ledger-notice')?.textContent || '';
        return {
          quoteCount: quoteNodes.length,
          sortedAsc,
          minScore: scores[0],
          maxScore: scores[scores.length - 1],
          replyDots,
          haloLabel,
          ledgerNotice,
          perf: window.__orbitPerf,
        };
      });

      const ex2Boxes = await collectVisibleLabelBoxes(page);
      const ex2Overlaps = checkLabelOverlaps(ex2Boxes);

      summary.example2 = {
        ...ex2Data,
        visibleLabels: ex2Boxes.length,
        labelOverlaps: ex2Overlaps.length,
        overlapPairs: ex2Overlaps.map((o) => `${o.a} <-> ${o.b}`),
      };

      if (EXTRA_DIR) {
        await page.screenshot({ path: path.join(EXTRA_DIR, 'example2-desktop.png') });
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify(summary, null, 2));

  // Hard assertions
  const failures = [];
  if (!summary.landingNoAutoFetch) failures.push('Landing page auto-fetched or missing hero prefill');
  if (summary.example1.quoteCount < 13) failures.push(`Expected at least 13 quotes in Example 1, got ${summary.example1.quoteCount}`);
  if (!summary.example1.centreVisible) failures.push('Example 1 centre post not visible');
  if (!summary.example1.haloLabel.includes('No direct replies')) failures.push(`Unexpected empty halo label: ${summary.example1.haloLabel}`);
  if (summary.example1.labelOverlaps > 0) failures.push(`Example 1 label overlaps: ${summary.example1.overlapPairs.join(', ')}`);
  if (summary.example1Cache.cacheRenderMs > 300) failures.push(`Cache render exceeded 300ms: ${summary.example1Cache.cacheRenderMs}ms`);
  if (summary.inspector.replyItems < 1) failures.push('Inspector did not render divy.zone replies');
  if (summary.mobile.scrollWidth > summary.mobile.clientWidth) failures.push(`Mobile horizontal overflow: ${summary.mobile.scrollWidth} > ${summary.mobile.clientWidth}`);
  if (summary.example2.replyDots < 20) failures.push(`Expected populated inner halo in Example 2, got ${summary.example2.replyDots} reply dots`);
  if (!summary.example2.sortedAsc) failures.push('Example 2 quotes are not sorted ascending by score');
  if (summary.example2.labelOverlaps > 0) failures.push(`Example 2 label overlaps: ${summary.example2.overlapPairs.join(', ')}`);
  if (summary.consoleErrors.length > 0) failures.push(`Console errors: ${summary.consoleErrors.join('; ')}`);
  if (summary.pageErrors.length > 0) failures.push(`Page errors: ${summary.pageErrors.join('; ')}`);
  if (summary.failedRequests.length > 0) failures.push(`Failed requests: ${summary.failedRequests.join('; ')}`);

  if (failures.length > 0) {
    console.error('\nVerification failed:\n- ' + failures.join('\n- '));
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
