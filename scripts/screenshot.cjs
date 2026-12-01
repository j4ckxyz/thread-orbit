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

function parseHexColor(str) {
  const s = String(str || '').trim();
  const m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    return [
      parseInt(m[1].slice(0, 2), 16),
      parseInt(m[1].slice(2, 4), 16),
      parseInt(m[1].slice(4, 6), 16),
    ];
  }
  const rgb = s.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function relativeLuminance([r, g, b]) {
  const lin = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(hexA, hexB) {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  if (!a || !b) return 0;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return Number(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2));
}

function rectsIntersect(a, b, pad = 0.5) {
  return !(
    a.right <= b.left + pad ||
    b.right <= a.left + pad ||
    a.bottom <= b.top + pad ||
    b.bottom <= a.top + pad
  );
}

function checkLabelOverlaps(boxes) {
  const overlaps = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (rectsIntersect(boxes[i], boxes[j])) {
        overlaps.push({ a: boxes[i].handle, b: boxes[j].handle });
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
    return els
      .map((g) => {
        const cs = window.getComputedStyle(g);
        if (cs.display === 'none' || cs.visibility === 'hidden') return null;
        const pill = g.querySelector('.quote-label-pill');
        const handle = g.querySelector('.quote-label-handle')?.textContent || '';
        const title = g.getAttribute('title') || '';
        const r = (pill || g).getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return null;
        return {
          handle,
          title,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      })
      .filter(Boolean);
  });
}

async function measureThemeContrast(page) {
  const tokens = await page.evaluate(() => {
    const cs = window.getComputedStyle(document.documentElement);
    return {
      canvas: cs.getPropertyValue('--bg-canvas').trim(),
      orbitMinor: cs.getPropertyValue('--orbit-line').trim(),
      orbitMajor: cs.getPropertyValue('--orbit-line-major').trim(),
    };
  });
  return {
    ...tokens,
    minorRatio: contrastRatio(tokens.orbitMinor, tokens.canvas),
    majorRatio: contrastRatio(tokens.orbitMajor, tokens.canvas),
  };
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
    contrast: {},
    example1: {},
    example1Cache: {},
    inspector: {},
    mobileExample1: {},
    mobileExample2: {},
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
      await ctx.close();
    }

    // 2. Example 1 — Desktop 1440x900 light + dark contrast + inspector + cache hit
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
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(950);

      summary.contrast.light = await measureThemeContrast(page);

      const ex1Data = await page.evaluate(() => {
        const stageRect = document.getElementById('orbit-stage').getBoundingClientRect();
        const vp = document.getElementById('orbit-viewport');
        const m = (vp?.getAttribute('transform') || '').match(/scale\(([\d.]+)\)/);
        const svgScale = m ? Number(m[1]) : 1;

        const quoteNodes = Array.from(document.querySelectorAll('.quote-node'));
        const scores = quoteNodes.map((n) => Number(n.getAttribute('data-score')));
        const sortedAsc = scores.every((s, i) => i === 0 || s >= scores[i - 1]);
        const ledgerRows = document.querySelectorAll('.ledger-row').length;
        const centreEl = document.querySelector('[data-role="centre-post"]');
        const centreBody = document.querySelector('.centre-text');
        const centreCounts = document.querySelector('.centre-counts');
        const bodyCssPx = centreBody ? parseFloat(getComputedStyle(centreBody).fontSize) : 0;
        const countsCssPx = centreCounts ? parseFloat(getComputedStyle(centreCounts).fontSize) : 0;

        const firstHandle = document.querySelector('.quote-label-handle');
        const firstScore = document.querySelector('.quote-label-score');
        const handleCssPx = firstHandle ? parseFloat(getComputedStyle(firstHandle).fontSize) : 0;
        const scoreCssPx = firstScore ? parseFloat(getComputedStyle(firstScore).fontSize) : 0;

        const haloLabel =
          document.querySelector('[data-role="inner-halo-label"] text')?.textContent || '';
        const replyDots = document.querySelectorAll('.reply-node').length;
        const mapKeyEl = document.getElementById('stage-map-key');
        const mapKeyRect = mapKeyEl && !mapKeyEl.hidden ? mapKeyEl.getBoundingClientRect() : null;
        const quietEl = document.querySelector('[data-role="scale-quietest"]');
        const loudEl = document.querySelector('[data-role="scale-loudest"]');
        const quietRect = quietEl ? quietEl.getBoundingClientRect() : null;
        const loudRect = loudEl ? loudEl.getBoundingClientRect() : null;

        const ledgerShell = document.getElementById('ledger-scroll-shell');
        const ledgerWrap = document.getElementById('ledger-list-wrap');
        const ledgerCue = ledgerShell?.querySelector('.scroll-fade-cue');
        const ledgerWrapRect = ledgerWrap ? ledgerWrap.getBoundingClientRect() : null;
        const ledgerCueRect = ledgerCue ? ledgerCue.getBoundingClientRect() : null;
        const ledgerCueHits =
          ledgerCueRect && ledgerCueRect.width > 0 && ledgerCueRect.height > 0
            ? document
                .elementsFromPoint(
                  ledgerCueRect.left + ledgerCueRect.width / 2,
                  ledgerCueRect.top + ledgerCueRect.height / 2,
                )
                .map((el) => (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : el.tagName.toLowerCase()))
            : [];
        const topShortcut = document.getElementById('ledger-top-btn');
        const colHead = document.getElementById('ledger-col-head');
        const statusText = document.getElementById('status-readout')?.textContent?.trim() || '';
        const ledgerHeadingText = document.getElementById('ledger-heading')?.textContent?.trim() || '';
        const legendText = document.querySelector('.legend-block')?.textContent?.replace(/\s+/g, ' ').trim() || '';
        const stageKeyText = mapKeyEl?.textContent?.replace(/\s+/g, ' ').trim() || '';

        return {
          quoteCount: quoteNodes.length,
          sortedAsc,
          scores,
          ledgerRows,
          centreVisible: Boolean(centreEl),
          svgScale: Number(svgScale.toFixed(4)),
          effectiveCentreBodyPx: Number((bodyCssPx * svgScale).toFixed(2)),
          effectiveCentreCountsPx: Number((countsCssPx * svgScale).toFixed(2)),
          effectiveHandlePx: Number((handleCssPx * svgScale).toFixed(2)),
          effectiveScorePx: Number((scoreCssPx * svgScale).toFixed(2)),
          haloLabel,
          replyDots,
          mapKeyVisible: Boolean(mapKeyRect && mapKeyRect.width > 0),
          mapKeyRect: mapKeyRect
            ? { left: mapKeyRect.left, top: mapKeyRect.top, right: mapKeyRect.right, bottom: mapKeyRect.bottom }
            : null,
          quietestVisible: Boolean(quietRect && quietRect.width > 0),
          loudestVisible: Boolean(loudRect && loudRect.width > 0),
          quietRect: quietRect
            ? { left: quietRect.left, top: quietRect.top, right: quietRect.right, bottom: quietRect.bottom }
            : null,
          loudRect: loudRect
            ? { left: loudRect.left, top: loudRect.top, right: loudRect.right, bottom: loudRect.bottom }
            : null,
          stageRect: {
            left: stageRect.left,
            top: stageRect.top,
            right: stageRect.right,
            bottom: stageRect.bottom,
          },
          statusText,
          ledgerHeadingText,
          legendText,
          stageKeyText,
          mostEngagedText: topShortcut ? topShortcut.textContent.replace(/\s+/g, ' ').trim() : '',
          ledgerColHeadVisible: Boolean(colHead && !colHead.hidden),
          ledgerHasScrollCue: Boolean(ledgerShell?.classList.contains('has-more-below')),
          ledgerWrapRect: ledgerWrapRect
            ? {
                top: Number(ledgerWrapRect.top.toFixed(1)),
                bottom: Number(ledgerWrapRect.bottom.toFixed(1)),
                height: Number(ledgerWrapRect.height.toFixed(1)),
                scrollHeight: ledgerWrap.scrollHeight,
              }
            : null,
          ledgerCueRect: ledgerCueRect
            ? {
                top: Number(ledgerCueRect.top.toFixed(1)),
                bottom: Number(ledgerCueRect.bottom.toFixed(1)),
                height: Number(ledgerCueRect.height.toFixed(1)),
              }
            : null,
          ledgerCueHits,
          perf: window.__orbitPerf,
        };
      });

      const ex1Boxes = await collectVisibleLabelBoxes(page);
      const ex1Overlaps = checkLabelOverlaps(ex1Boxes);
      const clippedLabels = ex1Boxes.filter(
        (b) =>
          b.left < ex1Data.stageRect.left - 1 ||
          b.right > ex1Data.stageRect.right + 1 ||
          b.top < ex1Data.stageRect.top - 1 ||
          b.bottom > ex1Data.stageRect.bottom + 1,
      );
      const keyCollisions = ex1Data.mapKeyRect
        ? ex1Boxes.filter((b) => rectsIntersect(b, ex1Data.mapKeyRect, 0))
        : [];
      const scaleCollisions = ex1Boxes.filter(
        (b) =>
          (ex1Data.quietRect && rectsIntersect(b, ex1Data.quietRect, 0)) ||
          (ex1Data.loudRect && rectsIntersect(b, ex1Data.loudRect, 0)),
      );
      const allLabelsHaveTitle = ex1Boxes.every((b) => b.title.startsWith('@'));

      summary.example1 = {
        ...ex1Data,
        visibleLabels: ex1Boxes.length,
        allLabelsHaveTitle,
        labelOverlaps: ex1Overlaps.length,
        overlapPairs: ex1Overlaps.map((o) => `${o.a} <-> ${o.b}`),
        clippedLabels: clippedLabels.map((b) => b.handle),
        keyCollisions: keyCollisions.map((b) => b.handle),
        scaleCollisions: scaleCollisions.map((b) => b.handle),
      };

      await page.screenshot({ path: path.join(OUT_DIR, 'desktop.png') });

      // Test "Most engaged" shortcut clicks & selects last quote
      await page.click('#ledger-top-btn');
      await page.waitForSelector('#inspector-panel:not([hidden])');
      const topSelectedBadge = await page.textContent('#inspector-rank-badge');
      summary.example1.mostEngagedJumpBadge = topSelectedBadge?.trim() || '';
      await page.click('#inspector-close-btn');
      await page.waitForSelector('#inspector-panel', { state: 'hidden' });

      // 3. Open inspector on divy.zone quote (has direct + nested reply)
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

      await page.screenshot({ path: path.join(OUT_DIR, 'inspector.png') });

      const inspectorBeforeScroll = await page.evaluate(() => {
        const headerBadge = document.getElementById('inspector-rank-badge')?.textContent?.trim() || '';
        const breakdownCells = Array.from(document.querySelectorAll('.breakdown-cell')).map((c) =>
          c.textContent.replace(/\s+/g, ' ').trim(),
        );
        const repliesHeading = document.querySelector('.replies-heading')?.textContent?.trim() || '';
        const depth1 = document.querySelector('.reply-item[data-depth="1"]');
        const depth2 = document.querySelector('.reply-item[data-depth="2"]');
        const nestedList = document.querySelector('.reply-tree-nested');
        const nestedIndentPx =
          depth1 && depth2
            ? Number((depth2.getBoundingClientRect().left - depth1.getBoundingClientRect().left).toFixed(1))
            : 0;
        const railBorderWidth = nestedList ? getComputedStyle(nestedList).borderLeftWidth : '';
        const replyContext = depth2?.querySelector('.reply-context')?.textContent?.trim() || '';
        const wrap = document.getElementById('inspector-body-wrap');
        const body = document.getElementById('inspector-body');
        const cue = wrap?.querySelector('.scroll-fade-cue');
        const bodyRect = body ? body.getBoundingClientRect() : null;
        const cueRect = cue ? cue.getBoundingClientRect() : null;
        const cueHits =
          cueRect && cueRect.width > 0 && cueRect.height > 0
            ? document
                .elementsFromPoint(
                  cueRect.left + cueRect.width / 2,
                  cueRect.top + cueRect.height / 2,
                )
                .map((el) => (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : el.tagName.toLowerCase()))
            : [];
        return {
          headerBadge,
          handle: document.querySelector('.insp-handle')?.textContent || '',
          breakdownCells,
          repliesHeading,
          replyItems: document.querySelectorAll('#inspector-body .reply-item').length,
          nestedIndentPx,
          railBorderWidth,
          replyContext,
          scoreTotal: document.querySelector('.breakdown-total')?.textContent || '',
          hasCanonicalLink: Boolean(
            document.querySelector('#inspector-body a.external-link[href*="bsky.app"]'),
          ),
          hasScrollCueAtTop: Boolean(wrap?.classList.contains('has-more-below')),
          scrollHeight: body?.scrollHeight || 0,
          clientHeight: body?.clientHeight || 0,
          bodyRect: bodyRect
            ? {
                top: Number(bodyRect.top.toFixed(1)),
                bottom: Number(bodyRect.bottom.toFixed(1)),
                height: Number(bodyRect.height.toFixed(1)),
              }
            : null,
          cueRect: cueRect
            ? {
                top: Number(cueRect.top.toFixed(1)),
                bottom: Number(cueRect.bottom.toFixed(1)),
                height: Number(cueRect.height.toFixed(1)),
              }
            : null,
          cueHits,
        };
      });

      // Scroll inspector body to bottom and confirm last reply action row is reachable
      const inspectorAfterScroll = await page.evaluate(() => {
        const body = document.getElementById('inspector-body');
        const wrap = document.getElementById('inspector-body-wrap');
        body.scrollTop = body.scrollHeight;
        body.dispatchEvent(new Event('scroll'));
        const items = document.querySelectorAll('#inspector-body .reply-item');
        const lastFoot = items[items.length - 1]?.querySelector('.reply-foot');
        const bodyRect = body.getBoundingClientRect();
        const footRect = lastFoot?.getBoundingClientRect();
        return {
          hasScrollCueAtBottom: Boolean(wrap?.classList.contains('has-more-below')),
          lastReplyFootVisible: Boolean(
            footRect && footRect.bottom <= bodyRect.bottom + 2 && footRect.top >= bodyRect.top,
          ),
        };
      });

      summary.inspector = { ...inspectorBeforeScroll, ...inspectorAfterScroll };

      // 4. Reload Example 1 from localStorage cache to measure cache-hit speed
      await page.goto(target1, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.fromCache === true,
        { timeout: 10_000 },
      );
      summary.example1Cache = await page.evaluate(() => window.__orbitPerf);

      // Dark mode contrast measurement (and optional screenshot)
      {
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
        summary.contrast.dark = await measureThemeContrast(darkPage);
        if (EXTRA_DIR) {
          await darkPage.screenshot({ path: path.join(EXTRA_DIR, 'desktop-dark.png') });
        }
        await darkCtx.close();
      }

      await ctx.close();
    }

    // 5. Mobile 390x844, Example 1
    {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
      });
      const page = await ctx.newPage();
      attachErrorListeners(page, 'mobile1');

      const target1 = `${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_1)}`;
      await page.goto(target1, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.totalMs > 0,
        { timeout: 20_000 },
      );
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);

      await page.screenshot({ path: path.join(OUT_DIR, 'mobile.png') });

      const mob1 = await page.evaluate(() => {
        const vp = document.getElementById('orbit-viewport');
        const m = (vp?.getAttribute('transform') || '').match(/scale\(([\d.]+)\)/);
        const svgScale = m ? Number(m[1]) : 0;

        const visibleLabels = Array.from(document.querySelectorAll('.quote-label-group')).filter((el) => {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return cs.display !== 'none' && r.width > 0 && r.height > 0;
        }).length;

        const haloLabelEl = document.querySelector('[data-role="inner-halo-label"]');
        const haloLabelVisible = Boolean(
          haloLabelEl && getComputedStyle(haloLabelEl).display !== 'none' && haloLabelEl.getBoundingClientRect().width > 0,
        );

        const controlsEl = document.querySelector('.map-controls');
        const mapControlsVisible = Boolean(
          controlsEl && getComputedStyle(controlsEl).display !== 'none' && controlsEl.getBoundingClientRect().width > 0,
        );

        const captionEl = document.getElementById('mobile-map-caption');
        const captionVisible = Boolean(
          captionEl && !captionEl.hidden && getComputedStyle(captionEl).display !== 'none' && captionEl.getBoundingClientRect().height > 0,
        );

        const measureControls = (selectors) => {
          const out = [];
          for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            out.push({
              selector: sel,
              width: Number(r.width.toFixed(1)),
              height: Number(r.height.toFixed(1)),
            });
          }
          return out;
        };

        const mainControls = measureControls([
          '#load-btn',
          '#example-hero-btn',
          '#theme-btn',
          '#clear-input-btn',
          '#mobile-replies-btn',
          '#mobile-quotes-link',
          '#ledger-top-btn',
          '.ledger-row',
        ]);

        const svgInteractiveCount = document.querySelectorAll(
          '#orbit-svg [role="button"], #orbit-svg [tabindex]',
        ).length;

        const centreCardEl = document.querySelector('.centre-card');
        const centreCardVisible = Boolean(
          centreCardEl &&
            getComputedStyle(centreCardEl).display !== 'none' &&
            centreCardEl.getBoundingClientRect().width > 0,
        );
        const svgTextCount = document.querySelectorAll('#orbit-svg text').length;
        const svgForeignObjectCount = document.querySelectorAll('#orbit-svg foreignObject').length;
        const stageRect = document.getElementById('orbit-stage')?.getBoundingClientRect();
        const markerEl = document.getElementById('mobile-centre-marker');
        const markerRect =
          markerEl && !markerEl.hidden && getComputedStyle(markerEl).display !== 'none'
            ? markerEl.getBoundingClientRect()
            : null;

        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          svgScale: Number(svgScale.toFixed(4)),
          visibleLabels,
          haloLabelVisible,
          mapControlsVisible,
          captionVisible,
          captionText: captionEl?.textContent?.trim() || '',
          centreCardVisible,
          svgTextCount,
          svgForeignObjectCount,
          markerRect: markerRect
            ? {
                left: Number(markerRect.left.toFixed(1)),
                top: Number(markerRect.top.toFixed(1)),
                width: Number(markerRect.width.toFixed(1)),
                height: Number(markerRect.height.toFixed(1)),
                centerOffsetX: Number(
                  (markerRect.left + markerRect.width / 2 - (stageRect.left + stageRect.width / 2)).toFixed(1),
                ),
                centerOffsetY: Number(
                  (markerRect.top + markerRect.height / 2 - (stageRect.top + stageRect.height / 2)).toFixed(1),
                ),
              }
            : null,
          summaryRepliesText: document.getElementById('mobile-replies-count')?.textContent?.trim() || '',
          summaryQuotesText: document.getElementById('mobile-quotes-count')?.textContent?.trim() || '',
          quoteNodes: document.querySelectorAll('.quote-node').length,
          ledgerRows: document.querySelectorAll('.ledger-row').length,
          svgInteractiveCount,
          mainControls,
        };
      });

      // Click quotes summary link and verify ledger is in view
      await page.click('#mobile-quotes-link');
      await page.waitForTimeout(350);
      const ledgerReached = await page.evaluate(() => {
        const r = document.getElementById('ledger-heading').getBoundingClientRect();
        return r.top >= -10 && r.top < window.innerHeight;
      });

      // Open inspector on mobile to measure back/prev/next/close control sizes
      await page.click('.ledger-row[data-quote-index="0"]');
      await page.waitForSelector('#inspector-panel:not([hidden])');
      await page.waitForTimeout(200);
      const inspectorControls = await page.evaluate(() => {
        const sels = ['#inspector-back-btn', '#inspector-prev-btn', '#inspector-next-btn', '#inspector-close-btn'];
        return sels.map((sel) => {
          const r = document.querySelector(sel).getBoundingClientRect();
          return { selector: sel, width: Number(r.width.toFixed(1)), height: Number(r.height.toFixed(1)) };
        });
      });

      const allControls = [...mob1.mainControls, ...inspectorControls];
      const undersizedControls = allControls.filter((c) => c.width < 43.5 || c.height < 43.5);

      summary.mobileExample1 = {
        ...mob1,
        ledgerReached,
        inspectorControls,
        undersizedControls,
      };

      await ctx.close();
    }

    // 6. Mobile 390x844, Example 2 (81 direct replies -> centre inspector)
    {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
      });
      const page = await ctx.newPage();
      attachErrorListeners(page, 'mobile2');

      const target2 = `${BASE_URL}/?url=${encodeURIComponent(EXAMPLE_2)}`;
      await page.goto(target2, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => window.__orbitPerf && window.__orbitPerf.totalMs > 0,
        { timeout: 25_000 },
      );
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);

      const beforeClick = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        summaryRepliesText: document.getElementById('mobile-replies-count')?.textContent?.trim() || '',
        summaryQuotesText: document.getElementById('mobile-quotes-count')?.textContent?.trim() || '',
        ledgerRows: document.querySelectorAll('.ledger-row').length,
      }));

      await page.click('#mobile-replies-btn');
      await page.waitForSelector('#inspector-panel:not([hidden])');
      await page.waitForSelector('#inspector-body .reply-item');
      await page.waitForTimeout(250);

      const centreInsp = await page.evaluate(() => ({
        headerBadge: document.getElementById('inspector-rank-badge')?.textContent?.trim() || '',
        repliesHeading: document.querySelector('.replies-heading')?.textContent?.trim() || '',
        replyItems: document.querySelectorAll('#inspector-body .reply-item').length,
      }));

      if (EXTRA_DIR) {
        await page.screenshot({ path: path.join(EXTRA_DIR, 'mobile-ex2-inspector.png') });
      }

      summary.mobileExample2 = { ...beforeClick, centreInsp };
      await ctx.close();
    }

    // 7. Example 2 — Desktop 1440x900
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
  if (summary.contrast.light.minorRatio < 2.5) failures.push(`Light minor orbit contrast < 2.5: ${summary.contrast.light.minorRatio}`);
  if (summary.contrast.light.majorRatio < 2.9) failures.push(`Light major orbit contrast < 2.9: ${summary.contrast.light.majorRatio}`);
  if (summary.contrast.dark.minorRatio < 2.5) failures.push(`Dark minor orbit contrast < 2.5: ${summary.contrast.dark.minorRatio}`);
  if (summary.contrast.dark.majorRatio < 2.9) failures.push(`Dark major orbit contrast < 2.9: ${summary.contrast.dark.majorRatio}`);

  if (summary.example1.quoteCount < 13) failures.push(`Expected >= 13 quotes in Example 1, got ${summary.example1.quoteCount}`);
  if (!summary.example1.sortedAsc) failures.push('Example 1 quotes not sorted ascending');
  if (!summary.example1.centreVisible) failures.push('Example 1 centre post not visible');
  if (!summary.example1.haloLabel.includes('No direct replies')) failures.push(`Unexpected empty halo label: ${summary.example1.haloLabel}`);
  if (!summary.example1.mapKeyVisible) failures.push('Desktop map-local key not visible');
  if (!summary.example1.quietestVisible || !summary.example1.loudestVisible) failures.push('Radial quietest/loudest markers missing');
  if (!summary.example1.allLabelsHaveTitle) failures.push('Some map labels missing full-handle title');
  if (summary.example1.effectiveCentreBodyPx < 12) failures.push(`Centre body effective size < 12px: ${summary.example1.effectiveCentreBodyPx}`);
  if (summary.example1.effectiveCentreCountsPx < 11) failures.push(`Centre counts effective size < 11px: ${summary.example1.effectiveCentreCountsPx}`);
  if (summary.example1.effectiveScorePx < 11) failures.push(`Score label effective size < 11px: ${summary.example1.effectiveScorePx}`);
  if (summary.example1.labelOverlaps > 0) failures.push(`Example 1 label overlaps: ${summary.example1.overlapPairs.join(', ')}`);
  if (summary.example1.clippedLabels.length > 0) failures.push(`Example 1 clipped labels: ${summary.example1.clippedLabels.join(', ')}`);
  if (summary.example1.keyCollisions.length > 0) failures.push(`Map key collides with labels: ${summary.example1.keyCollisions.join(', ')}`);
  if (summary.example1.scaleCollisions.length > 0) failures.push(`Radial scale collides with labels: ${summary.example1.scaleCollisions.join(', ')}`);
  const forbiddenCueHits = ['.ledger-handle', '.ledger-main', '.ledger-row', '.reply-item', '.reply-text'];
  const hasForbiddenHit = (hits) =>
    (hits || []).some((h) => forbiddenCueHits.some((bad) => h.includes(bad)));

  if (!summary.example1.ledgerHasScrollCue) failures.push('Desktop ledger missing bottom scroll cue');
  if (hasForbiddenHit(summary.example1.ledgerCueHits)) {
    failures.push(`Ledger scroll cue overlaps content: ${summary.example1.ledgerCueHits.join(', ')}`);
  }
  if (
    summary.example1.ledgerWrapRect &&
    summary.example1.ledgerCueRect &&
    summary.example1.ledgerWrapRect.bottom > summary.example1.ledgerCueRect.top + 0.5
  ) {
    failures.push(
      `Ledger list wrap (${summary.example1.ledgerWrapRect.bottom}) overlaps scroll cue (${summary.example1.ledgerCueRect.top})`,
    );
  }
  if (!/\d+ quote posts?/.test(summary.example1.statusText) || /quote orbit/i.test(summary.example1.statusText)) {
    failures.push(`Status readout copy mismatch: ${summary.example1.statusText}`);
  }
  if (summary.example1.ledgerHeadingText !== 'Quote posts by engagement') {
    failures.push(`Ledger heading copy mismatch: ${summary.example1.ledgerHeadingText}`);
  }
  if (!summary.example1.legendText.includes('Outer rings: quote posts, quietest to loudest')) {
    failures.push(`Ledger legend copy mismatch: ${summary.example1.legendText}`);
  }
  if (!summary.example1.stageKeyText.includes('Outer rings: quote posts, quietest to loudest')) {
    failures.push(`Stage map key copy mismatch: ${summary.example1.stageKeyText}`);
  }

  if (summary.example1Cache.cacheRenderMs > 300) failures.push(`Cache render exceeded 300ms: ${summary.example1Cache.cacheRenderMs}ms`);

  if (!summary.inspector.headerBadge.includes('@divy.zone') || !summary.inspector.headerBadge.startsWith('Orbit ')) {
    failures.push(`Inspector header missing Orbit rank or handle: ${summary.inspector.headerBadge}`);
  }
  if (!summary.inspector.breakdownCells.includes('1 reply')) failures.push(`Inspector pluralisation defect: ${summary.inspector.breakdownCells.join(', ')}`);
  if (!summary.inspector.repliesHeading.includes('1 direct')) failures.push(`Inspector heading missing direct count: ${summary.inspector.repliesHeading}`);
  if (summary.inspector.nestedIndentPx < 20) failures.push(`Nested reply indent < 20px: ${summary.inspector.nestedIndentPx}px`);
  if (!summary.inspector.hasScrollCueAtTop) failures.push('Inspector missing bottom scroll cue when scrollable');
  if (hasForbiddenHit(summary.inspector.cueHits)) {
    failures.push(`Inspector scroll cue overlaps content: ${summary.inspector.cueHits.join(', ')}`);
  }
  if (
    summary.inspector.bodyRect &&
    summary.inspector.cueRect &&
    summary.inspector.bodyRect.bottom > summary.inspector.cueRect.top + 0.5
  ) {
    failures.push(
      `Inspector body (${summary.inspector.bodyRect.bottom}) overlaps scroll cue (${summary.inspector.cueRect.top})`,
    );
  }
  if (summary.inspector.hasScrollCueAtBottom) failures.push('Inspector scroll cue remained visible at bottom');
  if (!summary.inspector.lastReplyFootVisible) failures.push('Last reply action row not reachable at bottom of inspector');

  if (summary.mobileExample1.scrollWidth !== 390 || summary.mobileExample1.clientWidth !== 390) {
    failures.push(`Mobile Example 1 overflow: ${summary.mobileExample1.scrollWidth} / ${summary.mobileExample1.clientWidth}`);
  }
  if (summary.mobileExample1.visibleLabels > 0) failures.push(`Mobile still shows ${summary.mobileExample1.visibleLabels} quote labels`);
  if (summary.mobileExample1.haloLabelVisible) failures.push('Mobile still shows inner halo text');
  if (summary.mobileExample1.centreCardVisible) failures.push('Mobile still renders .centre-card microtype');
  if (summary.mobileExample1.svgTextCount > 0) failures.push(`Mobile SVG still contains ${summary.mobileExample1.svgTextCount} <text> elements`);
  if (summary.mobileExample1.svgForeignObjectCount > 0) failures.push(`Mobile SVG still contains ${summary.mobileExample1.svgForeignObjectCount} <foreignObject> elements`);
  if (!summary.mobileExample1.markerRect || summary.mobileExample1.markerRect.width < 12 || summary.mobileExample1.markerRect.width > 16) {
    failures.push(`Mobile screen-space centre marker missing or wrong size: ${JSON.stringify(summary.mobileExample1.markerRect)}`);
  }
  if (
    summary.mobileExample1.markerRect &&
    (Math.abs(summary.mobileExample1.markerRect.centerOffsetX) > 1.5 ||
      Math.abs(summary.mobileExample1.markerRect.centerOffsetY) > 1.5)
  ) {
    failures.push(`Mobile centre marker off-centre: ${JSON.stringify(summary.mobileExample1.markerRect)}`);
  }
  if (summary.mobileExample1.mapControlsVisible) failures.push('Mobile still shows map zoom/fit controls');
  if (!summary.mobileExample1.captionVisible || !summary.mobileExample1.captionText.includes('original post is at the centre')) {
    failures.push(`Mobile overview caption missing or incomplete: ${summary.mobileExample1.captionText}`);
  }
  if (summary.mobileExample1.svgInteractiveCount > 0) failures.push(`Mobile SVG still has ${summary.mobileExample1.svgInteractiveCount} interactive targets`);
  if (summary.mobileExample1.undersizedControls.length > 0) {
    failures.push(`Mobile controls < 44px: ${JSON.stringify(summary.mobileExample1.undersizedControls)}`);
  }
  if (!summary.mobileExample1.ledgerReached) failures.push('Mobile quotes summary anchor did not reach ledger');

  if (summary.mobileExample2.scrollWidth !== 390 || summary.mobileExample2.clientWidth !== 390) {
    failures.push(`Mobile Example 2 overflow: ${summary.mobileExample2.scrollWidth} / ${summary.mobileExample2.clientWidth}`);
  }
  if (!summary.mobileExample2.summaryRepliesText.includes('81 direct replies')) {
    failures.push(`Mobile Example 2 unexpected summary replies text: ${summary.mobileExample2.summaryRepliesText}`);
  }
  if (summary.mobileExample2.centreInsp.replyItems < 20) {
    failures.push(`Mobile Example 2 centre inspector missing reply tree (${summary.mobileExample2.centreInsp.replyItems} items)`);
  }

  if (summary.example2.replyDots < 20) failures.push(`Expected populated inner halo in Example 2, got ${summary.example2.replyDots} reply dots`);
  if (!summary.example2.sortedAsc) failures.push('Example 2 quotes not sorted ascending');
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
