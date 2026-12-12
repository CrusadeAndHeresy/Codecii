// @ts-nocheck
// Same code as the Add a book test model (claude.ai artifact), kept in step with it.
// Reading slot-chart badges by their shape instead of trusting a vision read of small icons.
// Each badge the page read boxed is cut from the page, its ring found, Prime spikes noticed, and the silhouette inside
// compared with every role icon (the standard set, or the book's own badges). A clear winner replaces the role the read gave.
import { roleKey, ROLE_KEYS } from './houseArt';

const S = 40; // comparison grid
const arr = (v) => (Array.isArray(v) ? v : []);

// Icons as filled masks on the comparison grid, in the badge frame (ring radius 50 units → S/2).
export async function iconMasks(icons) {
  const out = [];
  const draw = async (key, icon) => {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (typeof icon === 'string') { g.scale(S / 100, S / 100); g.fill(new Path2D(icon), 'evenodd'); }
    else {
      const img = new Image(); img.src = icon.href; await img.decode();
      const half = 50 * 0.56, k = Math.min((2 * half) / icon.width, (2 * half) / icon.height), w = icon.width * k, h = icon.height * k;
      g.scale(S / 100, S / 100); g.drawImage(img, 50 - w / 2, 50 - h / 2, w, h);
    }
    const d = g.getImageData(0, 0, S, S).data, m = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) m[i] = d[i * 4 + 3] / 255;
    let glyph = null;
    if (typeof icon !== 'string') { // the book's own glyph, filling the grid (cut icons are already trimmed to their ink)
      const c2 = document.createElement('canvas'); c2.width = c2.height = S;
      const g2 = c2.getContext('2d', { willReadFrequently: true }), img = new Image(); img.src = icon.href; await img.decode();
      const side = Math.max(icon.width, icon.height), dw = (icon.width / side) * S, dh = (icon.height / side) * S;
      g2.drawImage(img, (S - dw) / 2, (S - dh) / 2, dw, dh);
      const d2 = g2.getImageData(0, 0, S, S).data; glyph = new Float32Array(S * S);
      for (let i = 0; i < S * S; i++) glyph[i] = d2[i * 4 + 3] / 255;
    }
    out.push({ key, mask: m, glyph });
  };
  const book = icons.book ?? {};
  for (const [k, ic] of Object.entries(book)) await draw(k, ic);
  for (const [k, ic] of Object.entries(icons.core ?? {})) if (!book[k] && ROLE_KEYS[k]) await draw(k, ic);
  return out;
}

// A badge without a ring (a book's own square glyphs): its ink box, square, on the comparison grid.
function glyphOf(isInk, w, h, box) {
  let [minX, minY, maxX, maxY] = box ?? [w, h, -1, -1];
  if (!box) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (isInk(x, y)) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (maxX < 0) return null;
  const side = Math.max(maxX - minX + 1, maxY - minY + 1), ox = (minX + maxX + 1) / 2 - side / 2, oy = (minY + maxY + 1) / 2 - side / 2;
  const m = new Float32Array(S * S), cnt = new Float32Array(S * S);
  for (let y = Math.max(0, Math.floor(oy)); y < Math.min(h, oy + side); y++) for (let x = Math.max(0, Math.floor(ox)); x < Math.min(w, ox + side); x++) {
    const gx = Math.min(S - 1, Math.floor(((x - ox) / side) * S)), gy = Math.min(S - 1, Math.floor(((y - oy) / side) * S));
    cnt[gy * S + gx]++; if (isInk(x, y)) m[gy * S + gx]++;
  }
  for (let i = 0; i < S * S; i++) m[i] = cnt[i] ? m[i] / cnt[i] : 0;
  return m;
}

// Ink in a cut of the page: dark on light, or light on dark (a badge on a dark banner). The cut-off between ink and paper
// is worked out from the cut itself (Otsu), so grey print and aged paper still separate; it is kept to a sensible range.
export function inkOf(px, w, h) {
  const n = w * h, lum = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const y = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]); lum[i] = y; hist[y]++; }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = -1, cut = 150;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const v = wB * wF * ((sumB / wB) - (sum - sumB) / wF) ** 2;
    if (v > best) { best = v; cut = t; }
  }
  cut = Math.min(200, Math.max(90, cut));
  // light ink on a dark ground: the cut's edge is mostly dark
  let dark = 0, edge = 0;
  for (let x = 0; x < w; x++) { dark += (lum[x] < cut) + (lum[(h - 1) * w + x] < cut); edge += 2; }
  for (let y = 1; y < h - 1; y++) { dark += (lum[y * w] < cut) + (lum[y * w + w - 1] < cut); edge += 2; }
  const light = dark / edge > 0.6;
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = (light ? lum[i] > cut : lum[i] < cut) ? 1 : 0;
  ink.light = light; ink.lum = lum;
  return ink;
}

// One badge from the page. box: [x0, y0, x1, y1] as fractions of the page.
export function readBadge(canvas, box) {
  const [x0, y0, x1, y1] = arr(box).map(Number);
  if (![x0, y0, x1, y1].every((v) => v >= 0 && v <= 1) || x1 <= x0 || y1 <= y0) return null;
  const W = canvas.width, H = canvas.height, pw = (x1 - x0) * 0.35, ph = (y1 - y0) * 0.35;
  const sx = Math.max(0, Math.floor((x0 - pw) * W)), sy = Math.max(0, Math.floor((y0 - ph) * H));
  const w = Math.min(W - sx, Math.ceil((x1 - x0 + 2 * pw) * W)), h = Math.min(H - sy, Math.ceil((y1 - y0 + 2 * ph) * H));
  if (w < 12 || h < 12) return null;
  const px = canvas.getContext('2d').getImageData(sx, sy, w, h).data;
  const ink = inkOf(px, w, h);
  // connected parts; the ring (with any spikes) is the part with the biggest box
  const lab = new Int32Array(w * h).fill(-1), parts = [];
  for (let i = 0; i < w * h; i++) {
    if (!ink[i] || lab[i] >= 0) continue;
    const id = parts.length, stack = [i]; lab[i] = id;
    let minX = w, minY = h, maxX = 0, maxY = 0, n = 0;
    while (stack.length) {
      const j = stack.pop(), x = j % w, y = (j / w) | 0; n++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < w * h && ink[k] && lab[k] < 0 && Math.abs((k % w) - x) <= 1) { lab[k] = id; stack.push(k); }
    }
    parts.push({ id, minX, minY, maxX, maxY, n, area: (maxX - minX + 1) * (maxY - minY + 1) });
  }
  if (!parts.length) return null;
  // this badge's ring: the biggest part whose box holds the middle of the cut (neighbouring badges don't)
  const mx = w / 2, my = h / 2;
  // (a chart's frame line can run through the cut: it spans the whole width or height, a ring doesn't)
  const holds = parts.filter((p) => p.minX <= mx && p.maxX >= mx && p.minY <= my && p.maxY >= my && p.maxX - p.minX < w * 0.95 && p.maxY - p.minY < h * 0.95);
  const ring = (holds.length ? holds : parts).reduce((a, b) => (b.area > a.area ? b : a));
  // ink of other badges cut in at the edges is left out
  for (const p of parts) if (p !== ring && (p.maxX < ring.minX || p.minX > ring.maxX || p.maxY < ring.minY || p.minY > ring.maxY)) for (let i = 0; i < w * h; i++) if (lab[i] === p.id) ink[i] = 0;
  // the ring's centre: of the points near the ring's box centre, the one around which some circle is most completely ink
  const maxR = Math.ceil(Math.hypot(w, h) / 2), minR = Math.max(8, Math.round(0.3 * Math.min((x1 - x0) * W, (y1 - y0) * H)));
  const profile = (x0, y0) => {
    const hit = new Float32Array(maxR + 1), all = new Float32Array(maxR + 1);
    for (let i = 0; i < w * h; i += 1) { const d = Math.round(Math.hypot((i % w) - x0, ((i / w) | 0) - y0)); if (d <= maxR) { all[d]++; if (ink[i]) hit[d]++; } }
    return { hit, all };
  };
  const bx = (ring.minX + ring.maxX) / 2, by = (ring.minY + ring.maxY) / 2, span = Math.max(3, Math.round(Math.max(ring.maxX - ring.minX, ring.maxY - ring.minY) * 0.15));
  let cx = bx, cy = by, bestScore = -1;
  for (let dy = -span; dy <= span; dy += 2) for (let dx = -span; dx <= span; dx += 2) {
    const { hit, all } = profile(bx + dx, by + dy);
    let sc = 0; for (let d = minR; d <= maxR; d++) if (all[d] > 12) sc = Math.max(sc, hit[d] / all[d] + d * 1e-4);
    if (sc > bestScore) { bestScore = sc; cx = bx + dx; cy = by + dy; }
  }
  const ox = cx, oy = cy; // and finer around the best (from a fixed point, so the search doesn't wander)
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const { hit, all } = profile(ox + dx, oy + dy);
    let sc = 0; for (let d = minR; d <= maxR; d++) if (all[d] > 12) sc = Math.max(sc, hit[d] / all[d] + d * 1e-4);
    if (sc > bestScore) { bestScore = sc; cx = ox + dx; cy = oy + dy; }
  }
  const { hit, all } = profile(cx, cy);
  let outer = -1;
  for (let d = maxR; d >= minR; d--) if (all[d] > 6 && hit[d] / all[d] > 0.8) { outer = d; break; }
  let inner = Math.max(outer, 0);
  while (inner > 3 && hit[inner - 1] / Math.max(1, all[inner - 1]) > 0.6) inner--;
  // ink outside the ring: a Prime slot's spikes (a little), or a square glyph's corners (a lot)
  let out = 0, ringN = 0;
  for (let d = inner; d <= outer; d++) ringN += hit[d];
  for (let i = 0; i < w * h; i++) if (lab[i] === ring.id) { const d = Math.hypot((i % w) - cx, ((i / w) | 0) - cy); if (d >= outer * 1.08 && d <= outer * 1.4) out++; }
  // a ring is a thin band; solid ink all the way in is a square glyph, not a ring
  if (outer < 6 || outer - inner > 0.3 * outer || out / Math.max(1, ringN) > 0.35) {
    // no ring: a glyph badge. Horns either side (a Prime slot in some books) make it much wider than tall: the square middle is the glyph.
    const g = ring, gw = g.maxX - g.minX + 1, gh = g.maxY - g.minY + 1;
    const prime = gw > gh * 1.25;
    const box = prime ? [Math.round((g.minX + g.maxX - gh) / 2), g.minY, Math.round((g.minX + g.maxX + gh) / 2), g.maxY] : [g.minX, g.minY, g.maxX, g.maxY];
    return { glyph: glyphOf((x, y) => ink[y * w + x] === 1, w, h, box), prime };
  }
  const prime = out / Math.max(1, ringN) > 0.03;
  // the silhouette: ink inside the ring's inner edge, on the comparison grid (ring outer edge = 50 units)
  const k = 50 / outer, m = new Float32Array(S * S), cnt = new Float32Array(S * S);
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0, d = Math.hypot(x - cx, y - cy);
    if (d > inner - 1) continue;
    const gx = Math.floor(((x - cx) * k + 50) * S / 100), gy = Math.floor(((y - cy) * k + 50) * S / 100);
    if (gx < 0 || gy < 0 || gx >= S || gy >= S) continue;
    cnt[gy * S + gx]++; if (ink[i]) m[gy * S + gx]++;
  }
  for (let i = 0; i < S * S; i++) m[i] = cnt[i] ? m[i] / cnt[i] : 0;
  return { mask: m, prime };
}

const iou = (a, b) => { let i = 0, u = 0; for (let j = 0; j < a.length; j++) { i += Math.min(a[j], b[j]); u += Math.max(a[j], b[j]); } return u ? i / u : 0; };
export function bestRole(badge, masks, said) {
  const pool = masks.filter((m) => (badge.glyph ? m.glyph : m.mask));
  const scored = pool.map((m) => ({ key: m.key, s: iou(badge.glyph ?? badge.mask, badge.glyph ? m.glyph : m.mask) })).sort((a, b) => b.s - a.s);
  const [a, b] = scored;
  if (!a || a.s < 0.4) return null;
  if (said === a.key) return { key: a.key, score: a.s, sure: true };
  if (!b || a.s - b.s >= 0.06) return { key: a.key, score: a.s, sure: true };
  if (said === b.key) return { key: b.key, score: b.s, sure: true }; // too close to call: the read's answer stands
  return { key: a.key, score: a.s, sure: false };
}

// Every boxed badge in the draft (slot chart badges and the role badge by each unit's name): read its shape and correct the
// role, and a chart badge's Prime, where the shape is clear. Pages are drawn one at a time and let go before the next, so a
// long book never holds more than one large page in memory. renderPage(pdfPage) → canvas.
// names: role key → the name to write (the book's own role names; otherwise the standard ones).
export async function checkBadges(m, { icons, renderPage, names = {} }) {
  const chartFixes = [], unitFixes = [], byPage = new Map();
  const push = (n, job) => { if (!n) return; if (!byPage.has(n)) byPage.set(n, []); byPage.get(n).push(job); };
  const charts = m.rules.filter((r) => arr(r.detachment?.chart?.rows).some((row) => arr(row).some((b) => b?.box)));
  for (const r of charts) push(r.detachment.chart.pdfPage, { r });
  for (const u of m.entities) if (u.type === 'unit' && u.roleIcon?.box && u.roleIcon.pdfPage) push(u.roleIcon.pdfPage, { u });
  if (!byPage.size) return { m, fixes: [] };
  const masks = await iconMasks(icons);
  const nameOf = (k) => names[k] ?? ROLE_KEYS[k];
  for (const [n, jobs] of byPage) {
    const canvas = await renderPage(n);
    try {
      for (const { r, u } of jobs) {
        if (r) r.detachment.chart.rows.forEach((row, i) => arr(row).forEach((b, j) => {
          if (!b?.box) return;
          const seen = readBadge(canvas, b.box);
          const best = seen && bestRole(seen, masks, roleKey(b.role));
          if (!best) return; // shape not clear: the read stands
          const was = `${b.role}${b.prime ? ' (Prime)' : ''}`;
          if (best.key !== roleKey(b.role)) b.role = nameOf(best.key) ?? b.role;
          b.prime = seen.prime;
          const now = `${b.role}${b.prime ? ' (Prime)' : ''}`;
          if (now !== was) chartFixes.push(`${r.name}, row ${i + 1} badge ${j + 1}: read as ${was}, the icon is ${now}${best.sure ? '' : ' (close call: check it)'}.`);
        }));
        if (u) {
          const seen = readBadge(canvas, u.roleIcon.box);
          const best = seen && bestRole(seen, masks, roleKey(u.role ?? ''));
          if (!best) continue;
          const name = nameOf(best.key);
          if (best.sure) u.roleChecked = true; // a clear badge: detachment slot limits won't overrule it
          if (name && roleKey(u.role ?? '') !== best.key) { unitFixes.push(`${u.name}: read as ${u.role ?? 'no role'}, the badge is ${name}${best.sure ? '' : ' (close call: check it)'}.`); u.role = name; }
        }
      }
    } finally { canvas.width = canvas.height = 0; }
  }
  // the slot list follows the chart (each role once, with its count and any "only" limit the text gave)
  for (const r of charts) {
    const old = arr(r.detachment.slots), by = new Map();
    for (const b of r.detachment.chart.rows.flat()) if (b?.role) { const x = by.get(b.role) ?? { count: 0, prime: 0 }; x.count++; if (b.prime) x.prime++; by.set(b.role, x); }
    r.detachment.slots = [...by].map(([role, x]) => { const was = old.find((o) => roleKey(o.role) === roleKey(role)); return { role, count: x.count, ...(x.prime ? { prime: x.prime } : {}), only: arr(was?.only) }; });
  }
  return { m, chartFixes, unitFixes };
}
