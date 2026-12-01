/**
 * Deterministic concentric orrery geometry and zero-overlap label placement.
 */

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const BASE_START_ANGLE = -Math.PI * 0.36;

function rectsOverlap(a, b, pad = 0) {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

function circleIntersectsRect(cx, cy, r, rect) {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
}

function estimateTextUnits(str) {
  let u = 0;
  for (const ch of String(str || '')) {
    if ('ilIjt1.,:;|!'.includes(ch)) u += 0.52;
    else if ('mwMW@'.includes(ch)) u += 1.25;
    else u += 0.88;
  }
  return u;
}

export function truncateHandle(handle, maxChars = 22) {
  if (!handle) return '@unknown';
  let d = handle.startsWith('@') ? handle.slice(1) : handle;
  if (d.length > maxChars && d.endsWith('.bsky.social')) {
    d = `${d.slice(0, -12)}.bsky`;
  }
  if (d.length > maxChars) d = `${d.slice(0, maxChars - 1)}…`;
  return `@${d}`;
}

function subtreeWeight(node) {
  let total = 1;
  for (const child of node.children || []) total += subtreeWeight(child);
  return total;
}

function maxTreeDepth(nodes) {
  let maxD = 0;
  const visit = (list) => {
    for (const n of list || []) {
      if (n.depth > maxD) maxD = n.depth;
      if (n.children?.length) visit(n.children);
    }
  };
  visit(nodes);
  return maxD;
}

function layoutCentreReplyHalo(replyTree, haloInnerR) {
  const roots = replyTree?.replies || [];
  if (!roots.length) {
    return { nodes: [], links: [], innerR: haloInnerR, outerR: haloInnerR, isEmpty: true };
  }

  const depthMax = Math.max(1, maxTreeDepth(roots));
  const depthStep = depthMax <= 3 ? 20 : depthMax <= 5 ? 16 : 13;
  const nodes = [];
  const links = [];
  const weights = roots.map((r) => Math.max(1, subtreeWeight(r) ** 0.72));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let cursor = -Math.PI / 2 + 0.14;
  const usableArc = Math.PI * 2 - 0.28;
  let maxReachedR = haloInnerR;

  function place(item, start, span, parent) {
    const angle = start + span / 2;
    const jitter = item.depth === 1 && roots.length > 36 ? (nodes.length % 2 ? 4.5 : -4.5) : 0;
    const r = haloInnerR + (item.depth - 1) * depthStep + jitter;
    if (r > maxReachedR) maxReachedR = r;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    const dotR = item.depth === 1 ? 3.8 : Math.max(2.3, 3.6 - item.depth * 0.3);
    const pos = { x, y, r, angle, dotR, node: item };
    nodes.push(pos);
    if (parent) links.push({ x1: parent.x, y1: parent.y, x2: x, y2: y });

    if (item.children?.length) {
      const cw = item.children.map((c) => Math.max(1, subtreeWeight(c) ** 0.78));
      const cSum = cw.reduce((a, b) => a + b, 0);
      const totalSpan = Math.max(span * 0.94, 0.08 * item.children.length);
      let cCursor = angle - totalSpan / 2;
      for (let i = 0; i < item.children.length; i += 1) {
        const s = (cw[i] / cSum) * totalSpan;
        place(item.children[i], cCursor, s, pos);
        cCursor += s;
      }
    }
  }

  for (let i = 0; i < roots.length; i += 1) {
    const span = (weights[i] / totalW) * usableArc;
    place(roots[i], cursor, span, null);
    cursor += span;
  }

  return { nodes, links, innerR: haloInnerR, outerR: maxReachedR + 18, isEmpty: false };
}

export function layoutQuoteMoons(replyTree, qx, qy, nodeR, outwardAngle) {
  const roots = replyTree?.replies || [];
  if (!roots.length) return { moons: [], links: [], orbits: [], maxExtent: nodeR };

  const moons = [];
  const links = [];
  const orbitSet = new Set();
  const baseR = nodeR + 9;
  const stepR = 7;

  const queue = roots.map((r, i) => ({
    item: r,
    parent: null,
    angle:
      outwardAngle +
      (i - (roots.length - 1) / 2) * Math.min(0.75, (Math.PI * 1.45) / Math.max(1, roots.length)),
  }));

  let maxExtent = nodeR;
  while (queue.length) {
    const { item, parent, angle } = queue.shift();
    const depthIdx = Math.min(item.depth - 1, 4);
    const orbitR = baseR + depthIdx * stepR;
    orbitSet.add(orbitR);
    const x = qx + Math.cos(angle) * orbitR;
    const y = qy + Math.sin(angle) * orbitR;
    const dotR = item.depth === 1 ? 3.0 : Math.max(1.8, 2.8 - depthIdx * 0.3);
    if (orbitR + dotR > maxExtent) maxExtent = orbitR + dotR;

    const moon = { x, y, r: dotR, depth: item.depth, node: item };
    moons.push(moon);
    links.push({ x1: parent ? parent.x : qx, y1: parent ? parent.y : qy, x2: x, y2: y });

    if (item.children?.length) {
      const len = item.children.length;
      for (let i = 0; i < len; i += 1) {
        queue.push({ item: item.children[i], parent: moon, angle: angle + (i - (len - 1) / 2) * 0.34 });
      }
    }
  }

  return { moons, links, orbits: [...orbitSet].sort((a, b) => a - b), maxExtent };
}

export function computeOrbitLayout(threadState, { stageWidth = 1072, stageHeight = 842 } = {}) {
  const quotes = threadState?.quotes || [];
  const count = quotes.length;
  const hasReplies = (threadState?.replyTree?.replies?.length || 0) > 0;

  const cardW = 476;
  const cardH = 286;
  const cardHalfDiag = Math.hypot(cardW / 2, cardH / 2);

  const haloInnerR = Math.round(cardHalfDiag + (hasReplies ? 28 : 24));
  const halo = layoutCentreReplyHalo(threadState?.replyTree, haloInnerR);

  const firstQuoteR = Math.round(halo.outerR + 38);
  const ringStep =
    count <= 8 ? 32 : count <= 16 ? 21 : count <= 32 ? 16 : count <= 55 ? 13 : 10;

  const quoteRadii = quotes.map((_, i) => firstQuoteR + i * ringStep);
  const lastQuoteR = count > 0 ? quoteRadii[count - 1] : halo.outerR;
  const outerR = count > 0 ? lastQuoteR + 38 : halo.outerR + 44;

  const usableW = Math.max(300, stageWidth - 76);
  const usableH = Math.max(260, stageHeight - 72);
  const estFit = Math.min(usableW / (outerR * 2 + 130), usableH / (outerR * 2 + 64));
  const labelScale = Math.min(2.05, Math.max(1, 1.06 / Math.max(0.38, estFit)));
  const scaleLabelFactor = Math.min(1.7, Math.max(1, labelScale * 0.92));

  const cardRect = { x: -cardW / 2 - 12, y: -cardH / 2 - 12, w: cardW + 24, h: cardH + 24 };
  const haloRingR = halo.isEmpty ? halo.innerR : halo.outerR;

  const reservedRects = [
    cardRect,
    // North inner-halo caption pill
    {
      x: -Math.round(78 * scaleLabelFactor),
      y: -haloRingR - Math.round(13 * scaleLabelFactor),
      w: Math.round(156 * scaleLabelFactor),
      h: Math.round(26 * scaleLabelFactor),
    },
  ];

  let radialScale = null;
  if (count >= 2) {
    const qW = Math.round(62 * scaleLabelFactor);
    const lW = Math.round(60 * scaleLabelFactor);
    const pillH = Math.round(20 * scaleLabelFactor);
    const quietY = Math.round(haloRingR + (firstQuoteR - haloRingR) * 0.5);
    const loudY = Math.round(lastQuoteR + 18 * scaleLabelFactor);
    const quietRect = { x: -qW / 2, y: quietY - pillH / 2, w: qW, h: pillH };
    const loudRect = { x: -lW / 2, y: loudY - pillH / 2, w: lW, h: pillH };
    const spokeCorridor = { x: -8, y: quietY, w: 16, h: Math.max(0, loudY - quietY) };
    reservedRects.push(quietRect, loudRect, spokeCorridor);
    radialScale = {
      startY: firstQuoteR,
      endY: lastQuoteR,
      quietY,
      loudY,
      quietRect,
      loudRect,
      scaleFactor: scaleLabelFactor,
      ticks: quoteRadii.map((r, i) => ({
        r,
        isMajor: i === 0 || i === count - 1 || (i + 1) % 5 === 0,
      })),
    };
  }

  const maxHandleChars = count > 24 ? 20 : 22;
  const prepared = quotes.map((q, i) => {
    const ratio = count > 1 ? i / (count - 1) : 1;
    const nodeR = Math.round((12 + ratio * 6) * 10) / 10;
    const handleText = truncateHandle(q.post.author.handle, maxHandleChars);
    const scoreText = String(q.post.score);
    const labelW = Math.round(
      (estimateTextUnits(handleText) * 7.6 + scoreText.length * 7.3 + 12) * labelScale + 14 * labelScale,
    );
    const labelH = Math.round(23 * labelScale);
    const hasMoons = (q.replyTree?.loadedCount || q.post.counts.replies || 0) > 0;
    return {
      quote: q,
      index: i,
      orbitR: quoteRadii[i],
      nodeR,
      clearanceR: nodeR + (hasMoons ? 16 : 6),
      handleText,
      scoreText,
      labelW,
      labelH,
    };
  });

  // Pass 1: Golden-angle spiral refined by pairwise node clearance along each ring
  const placedNodes = [];
  for (let i = 0; i < prepared.length; i += 1) {
    const item = prepared[i];
    const base = BASE_START_ANGLE + i * GOLDEN_ANGLE;
    const offsets = [0];
    for (let s = 1; s <= 24; s += 1) {
      const d = (s * Math.PI) / 24;
      offsets.push(d, -d);
    }

    let bestAngle = base;
    let bestScore = -Infinity;
    for (const d of offsets) {
      const theta = base + d;
      const x = Math.cos(theta) * item.orbitR;
      const y = Math.sin(theta) * item.orbitR;
      let minDist = Infinity;
      let collides = false;
      for (const other of placedNodes) {
        const dist = Math.hypot(x - other.x, y - other.y);
        if (dist < item.clearanceR + other.clearanceR + 10) collides = true;
        if (dist < minDist) minDist = dist;
      }
      const northDelta = Math.abs(Math.atan2(Math.sin(theta + Math.PI / 2), Math.cos(theta + Math.PI / 2)));
      const southDelta = Math.abs(Math.atan2(Math.sin(theta - Math.PI / 2), Math.cos(theta - Math.PI / 2)));
      const axisPen = (northDelta < 0.14 ? 32 : 0) + (southDelta < 0.18 ? 48 : 0);
      const hitsReserved = reservedRects.some((r) => circleIntersectsRect(x, y, item.nodeR + 6, r));
      const score = (collides || hitsReserved ? -10000 : 0) + minDist - Math.abs(d) * 14 - axisPen;
      if (score > bestScore) {
        bestScore = score;
        bestAngle = theta;
      }
      if (!collides && !hitsReserved && minDist > 42 && Math.abs(d) < 0.01 && axisPen === 0) break;
    }

    placedNodes.push({
      ...item,
      angle: bestAngle,
      x: Math.cos(bestAngle) * item.orbitR,
      y: Math.sin(bestAngle) * item.orbitR,
    });
  }

  // Pass 2: Zero-overlap label placement (with ring-sliding fallback)
  const placedLabels = [];
  const quoteLayouts = new Array(placedNodes.length);
  const order = placedNodes.map((_, idx) => idx).sort((a, b) => b - a);

  function findLabelBox(node, x, y, ignoreIdx) {
    const gap = node.nodeR + 7 * labelScale;
    const { labelW: w, labelH: h } = node;
    const right = Math.cos(node.angle) >= -0.05;
    const cands = right
      ? [
          { x: x + gap, y: y - h / 2 },
          { x: x - w / 2, y: y - gap - h },
          { x: x - w / 2, y: y + gap },
          { x: x - gap - w, y: y - h / 2 },
          { x: x + gap * 0.85, y: y - gap * 0.85 - h },
          { x: x + gap * 0.85, y: y + gap * 0.85 },
        ]
      : [
          { x: x - gap - w, y: y - h / 2 },
          { x: x - w / 2, y: y - gap - h },
          { x: x - w / 2, y: y + gap },
          { x: x + gap, y: y - h / 2 },
          { x: x - gap * 0.85 - w, y: y - gap * 0.85 - h },
          { x: x - gap * 0.85 - w, y: y + gap * 0.85 },
        ];

    for (const c of cands) {
      const rect = { x: c.x, y: c.y, w, h };
      if (reservedRects.some((r) => rectsOverlap(rect, r, 5))) continue;
      if (placedLabels.some((ex) => rectsOverlap(rect, ex, 4 * labelScale))) continue;
      let hitsNode = false;
      for (let j = 0; j < placedNodes.length; j += 1) {
        if (j === ignoreIdx) continue;
        if (circleIntersectsRect(placedNodes[j].x, placedNodes[j].y, placedNodes[j].nodeR + 4, rect)) {
          hitsNode = true;
          break;
        }
      }
      if (!hitsNode) return rect;
    }
    return null;
  }

  for (const idx of order) {
    const node = placedNodes[idx];
    let labelBox = findLabelBox(node, node.x, node.y, idx);

    if (!labelBox) {
      for (let s = 1; s <= 30 && !labelBox; s += 1) {
        const d = (s * Math.PI) / 30;
        for (const sign of [1, -1]) {
          const theta = node.angle + sign * d;
          const nx = Math.cos(theta) * node.orbitR;
          const ny = Math.sin(theta) * node.orbitR;
          let ok = true;
          for (let j = 0; j < placedNodes.length; j += 1) {
            if (j === idx) continue;
            if (Math.hypot(nx - placedNodes[j].x, ny - placedNodes[j].y) < node.clearanceR + placedNodes[j].clearanceR + 6) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          if (reservedRects.some((r) => circleIntersectsRect(nx, ny, node.nodeR + 5, r))) continue;
          if (placedLabels.some((ex) => circleIntersectsRect(nx, ny, node.nodeR + 4, ex))) continue;
          const prev = node.angle;
          node.angle = theta;
          const cand = findLabelBox(node, nx, ny, idx);
          if (cand) {
            node.x = nx;
            node.y = ny;
            labelBox = cand;
            break;
          }
          node.angle = prev;
        }
      }
    }

    const moonLayout = layoutQuoteMoons(node.quote.replyTree, node.x, node.y, node.nodeR, node.angle);
    const labelVisible = Boolean(labelBox);
    if (labelBox) {
      placedLabels.push(labelBox);
    } else {
      const right = Math.cos(node.angle) >= 0;
      const gap = node.nodeR + 7 * labelScale;
      labelBox = {
        x: right ? node.x + gap : node.x - gap - node.labelW,
        y: node.y - node.labelH / 2,
        w: node.labelW,
        h: node.labelH,
      };
    }

    quoteLayouts[idx] = { ...node, moonLayout, labelBox, labelVisible };
  }

  let minX = -outerR;
  let maxX = outerR;
  let minY = -outerR;
  let maxY = outerR;
  if (radialScale) {
    maxY = Math.max(maxY, radialScale.loudRect.y + radialScale.loudRect.h + 10);
  }
  for (const ql of quoteLayouts) {
    if (ql.labelVisible && ql.labelBox) {
      minX = Math.min(minX, ql.labelBox.x - 10);
      maxX = Math.max(maxX, ql.labelBox.x + ql.labelBox.w + 10);
      minY = Math.min(minY, ql.labelBox.y - 10);
      maxY = Math.max(maxY, ql.labelBox.y + ql.labelBox.h + 10);
    }
    const ext = ql.moonLayout.maxExtent + 8;
    minX = Math.min(minX, ql.x - ext);
    maxX = Math.max(maxX, ql.x + ext);
    minY = Math.min(minY, ql.y - ext);
    maxY = Math.max(maxY, ql.y + ext);
  }

  return {
    cardW,
    cardH,
    halo,
    outerR,
    labelScale,
    radialScale,
    quotes: quoteLayouts,
    circleBounds: { minX: -outerR, maxX: outerR, minY: -outerR, maxY: outerR, width: outerR * 2, height: outerR * 2 },
    bounds: { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY },
  };
}
