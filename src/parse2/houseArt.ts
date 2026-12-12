// @ts-nocheck
// Same code as the Add a book test model (claude.ai artifact), kept in step with it.
// Codecii house-style pictures, drawn from data instead of cropped from the book:
// detachment slot charts, battlefield-role explainers and deployment maps.
// Everything is SVG; svgToPng() turns it into the small PNG a book file carries.

export const INK = '#5f5f5f';
export const FRAME = '#9a9a9a';
export const ZONE = '#c6c0bb';
const FONT = "Cinzel, 'Cinzel Decorative', Georgia, serif";

// Standard role names the app knows, and the words books use for them.
export const ROLE_KEYS = {
  'warlord': 'Warlord', 'lord-of-war': 'Lord of War', 'high-command': 'High Command', 'command': 'Command',
  'retinue': 'Retinue', 'elites': 'Elites', 'war-engine': 'War-engine', 'troops': 'Troops', 'support': 'Support',
  'transport': 'Transport', 'heavy-assault': 'Heavy Assault', 'heavy-transport': 'Heavy Transport',
  'armour': 'Armour', 'recon': 'Recon', 'fast-attack': 'Fast Attack',
};
// A role name as a key: plurals and US spelling folded onto the standard roles ("War-engines" → war-engine, "Armor" →
// armour, "Lords of War" → lord-of-war). Any other name keeps its own spelling (a book's own role such as "Warboss" stays whole).
export function roleKey(name) {
  const k = String(name || '').toLowerCase().replace(/\bprime( slot)?\b/g, '').replace(/\barmor\b/g, 'armour').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  if (ROLE_KEYS[k]) return k;
  const folded = k.replace(/^lords-/, 'lord-').replace(/s$/, '');
  if (ROLE_KEYS[folded]) return folded;
  if (ROLE_KEYS[`${k}s`]) return `${k}s`; // "Elite", "Troop"
  return k;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// An icon is an SVG path in a 100x100 box (the standard silhouettes), or a picture cut from the book:
// { href: 'data:image/png;base64,…', width, height } drawn grey on clear, fitted inside the ring.
function iconMarkup(x, y, r, icon, s) {
  if (!icon) return '';
  if (typeof icon === 'string') return `<path transform="translate(${(x - 50 * s).toFixed(1)} ${(y - 50 * s).toFixed(1)}) scale(${s.toFixed(4)})" d="${icon}" fill="${INK}" fill-rule="evenodd"/>`;
  const half = r * 0.56, k = Math.min((2 * half) / icon.width, (2 * half) / icon.height);
  const w = icon.width * k, h = icon.height * k;
  return `<image x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" href="${icon.href}" xlink:href="${icon.href}"/>`;
}

// One badge, centred at (x, y), radius r. icon = SVG path in a 100x100 box whose ring is radius 50.
export function badge(x, y, r, icon, prime = false, zoom = 1.1) {
  const s = (r / 50) * zoom;
  let spikes = '';
  if (prime) {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (30 + 60 * i);
      const pt = (rad, da) => `${(x + rad * Math.cos(a + da)).toFixed(1)},${(y + rad * Math.sin(a + da)).toFixed(1)}`;
      spikes += `<polygon points="${pt(r * 1.32, 0)} ${pt(r * 0.96, 0.15)} ${pt(r * 0.96, -0.15)}" fill="${INK}"/>`;
    }
  }
  return `<g>${spikes}<circle cx="${x}" cy="${y}" r="${r - r * 0.05}" fill="#fff" stroke="${INK}" stroke-width="${(r * 0.1).toFixed(1)}"/>` +
    iconMarkup(x, y, r, icon, s) + '</g>';
}

// Detachment chart. det = { name, type: 'Primary Detachment' | 'Apex Detachment' | ..., rows: [[{ role, prime }]] }
// icons = { core: {key: path}, book?: {key: path} } — a book's own role icons win over the standard set.
export function chartSVG(det, icons) {
  const R = 48, GAP = 141, LEFT = 85, TOP = 172, ROW = 140;
  const rows = det.rows.filter((r) => r.length);
  const most = Math.max(4, ...rows.map((r) => r.length));
  const W = Math.max(733, LEFT * 2 + GAP * (most - 1));
  // a long name is set smaller so it never runs past the left edge (Cinzel capitals ≈ 0.72 em wide)
  const fit = (t) => Math.min(29, Math.floor((W - 72) / Math.max(1, String(t).length * 0.72)));
  const H = TOP + ROW * (rows.length - 1) + R + 26;
  const icon = (role) => { const k = roleKey(role); return icons.book?.[k] ? [icons.book[k], 0.92] : [icons.core[k] ?? '', 1.1]; };
  let out = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>` +
    `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" fill="none" stroke="${FRAME}" stroke-width="4"/>` +
    `<text x="${W - 36}" y="54" text-anchor="end" font-family="${FONT}" font-weight="700" font-size="${fit(det.name)}" fill="#1e1e1e">${esc(det.name)}</text>` +
    `<text x="${W - 36}" y="90" text-anchor="end" font-family="${FONT}" font-weight="700" font-size="${fit(`[${det.type || 'Detachment'}]`)}" fill="#1e1e1e">[${esc(det.type || 'Detachment')}]</text>`;
  rows.forEach((row, i) => row.forEach((slot, j) => { const [d, z] = icon(slot.role); out += badge(LEFT + GAP * j, TOP + ROW * i, R, d, !!slot.prime, z); }));
  return { svg: out + '</svg>', width: W, height: H };
}

// Battlefield-role explainer: the key to a set of badges (the book's own roles, or the standard ones).
export function rolesSVG(title, roles, icons, note) {
  const COLS = 4, CW = 173, CH = 150, R = 37;
  const n = roles.length + 1; // + the prime slot example
  const rows = Math.ceil(n / COLS);
  const W = 733, H = 120 + rows * CH + (note ? 50 : 20);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<rect width="${W}" height="${H}" fill="#fff"/><rect x="3" y="3" width="${W - 6}" height="${H - 6}" fill="none" stroke="${FRAME}" stroke-width="5"/>` +
    `<text x="${W / 2}" y="54" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="30" fill="#1e1e1e">${esc(title)}</text>` +
    `<text x="${W / 2}" y="84" text-anchor="middle" font-family="Georgia, serif" font-size="15" fill="#555">Each badge on a Detachment chart is one Force Organisation slot.</text>`;
  const all = [...roles.map((r) => ({ ...r })), { name: 'Prime slot', key: roles.find((r) => roleKey(r.key || r.name) === 'troops') ? 'troops' : roleKey(roles[0].key || roles[0].name), prime: true }];
  all.forEach((r, i) => {
    const x = 106 + CW * (i % COLS), y = 150 + CH * Math.floor(i / COLS);
    const k = roleKey(r.key || r.name);
    out += icons.book?.[k] ? badge(x, y, R, icons.book[k], !!r.prime, 0.92) : badge(x, y, R, icons.core[k] ?? '', !!r.prime);
    out += `<text x="${x}" y="${y + 66}" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="15" fill="#222">${esc(r.name)}</text>`;
  });
  if (note) out += `<text x="${W / 2}" y="${H - 26}" text-anchor="middle" font-family="Georgia, serif" font-size="13" fill="#777">${esc(note)}</text>`;
  return { svg: out + '</svg>', width: W, height: H };
}

// Deployment map. Inches, measured from the top-left corner of the board; y runs down.
// map = { title, width: 72, depth: 48, zones: [...], lines: [...], markers: [...], measures: [...], edges: true }
//   zone:    { label?, shape: 'rect', x, y, w, h } | { shape: 'poly', points: [[x,y],...] } | { shape: 'circle', x, y, r, clear?: true }
//   line:    { points: [[x,y],...], style?: 'dotted' | 'solid' }
//   marker:  { kind: 'objective', x, y, label? }
//   measure: { from: [x,y], to: [x,y], label }
export function mapSVG(map) {
  const BW = map.width || 72, BD = map.depth || 48;
  const U = 1000 / Math.max(BW, BD * 1.5); // px per inch
  const L = 24, T = map.title ? 92 : 50, edges = map.edges !== false;
  const W = L + BW * U + (edges ? 74 : 24), H = T + BD * U + (edges ? 60 : 24);
  const X = (x) => +(L + x * U).toFixed(1), Y = (y) => +(T + y * U).toFixed(1);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}"><rect width="100%" height="100%" fill="#fff"/>`;
  if (map.title) out += `<text x="${L - 4}" y="40" font-family="Georgia, serif" font-weight="700" font-size="28" fill="#1e1e1e">${esc(map.title)}</text>`;
  out += `<rect x="${X(0)}" y="${Y(0)}" width="${(BW * U).toFixed(1)}" height="${(BD * U).toFixed(1)}" fill="#fff"/>`;
  const labels = [];
  for (const z of map.zones || []) {
    const fill = z.clear ? '#fff' : ZONE, stroke = z.clear ? 'stroke="#aaa" stroke-width="1.2"' : '';
    if (z.shape === 'circle') out += `<circle cx="${X(z.x)}" cy="${Y(z.y)}" r="${(z.r * U).toFixed(1)}" fill="${fill}" ${stroke}/>`;
    else if (z.shape === 'poly') out += `<polygon points="${z.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}" fill="${fill}" ${stroke}/>`;
    else out += `<rect x="${X(z.x)}" y="${Y(z.y)}" width="${(z.w * U).toFixed(1)}" height="${(z.h * U).toFixed(1)}" fill="${fill}" ${stroke}/>`;
    if (z.label) {
      const c = z.labelAt || (z.shape === 'circle' ? [z.x, z.y] : z.shape === 'poly'
        ? [z.points.reduce((a, p) => a + p[0], 0) / z.points.length, z.points.reduce((a, p) => a + p[1], 0) / z.points.length]
        : [z.x + z.w / 2, z.y + z.h / 2]);
      labels.push([c, z.label]);
    }
  }
  for (const l of map.lines || []) {
    out += `<polyline points="${l.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}" fill="none" stroke="${l.style === 'solid' ? '#666' : '#9a9a9a'}" stroke-width="${l.style === 'solid' ? 2 : 1.6}" ${l.style === 'solid' ? '' : 'stroke-dasharray="2 4"'}/>`;
  }
  out += `<rect x="${X(0)}" y="${Y(0)}" width="${(BW * U).toFixed(1)}" height="${(BD * U).toFixed(1)}" fill="none" stroke="#9b9b9b" stroke-width="2"/>`;
  const arrow = (x1, y1, x2, y2, label, gap = true) => {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, vert = Math.abs(x2 - x1) < Math.abs(y2 - y1);
    const lw = String(label).length * 8 + 14;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const head = (x, y, dx, dy) => `<polygon points="${x},${y} ${(x - dx * 11 + dy * 4.5).toFixed(1)},${(y - dy * 11 - dx * 4.5).toFixed(1)} ${(x - dx * 11 - dy * 4.5).toFixed(1)},${(y - dy * 11 + dx * 4.5).toFixed(1)}" fill="#222"/>`;
    let s = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#222" stroke-width="1.6"/>` + head(x2, y2, ux, uy) + head(x1, y1, -ux, -uy);
    if (label) s += (gap ? (vert ? `<rect x="${mx - lw / 2}" y="${my - 11}" width="${lw}" height="22" fill="#fff" fill-opacity="0"/>` : `<rect x="${mx - lw / 2}" y="${my - 11}" width="${lw}" height="22" fill="#fff"/>`) : '') +
      (vert ? `<text x="${mx + 8}" y="${my + 5}" font-family="Georgia, serif" font-size="16" fill="#222">${esc(label)}</text>`
            : `<text x="${mx}" y="${my + 5}" text-anchor="middle" font-family="Georgia, serif" font-size="16" fill="#222">${esc(label)}</text>`);
    return s;
  };
  if (edges) {
    out += arrow(X(0), Y(0) - 22, X(BW), Y(0) - 22, `${BW}"`);
    out += arrow(X(BW) + 28, Y(0), X(BW) + 28, Y(BD), `${BD}"`);
  }
  const atMarker = (p) => (map.markers || []).some((k) => Math.abs(k.x - p[0]) < 0.01 && Math.abs(k.y - p[1]) < 0.01);
  for (const m of map.measures || []) {
    let [x1, y1, x2, y2] = [X(m.from[0]), Y(m.from[1]), X(m.to[0]), Y(m.to[1])];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / len, uy = (y2 - y1) / len, cut = 17;
    if (atMarker(m.from)) { x1 += ux * cut; y1 += uy * cut; }
    if (atMarker(m.to)) { x2 -= ux * cut; y2 -= uy * cut; }
    out += arrow(+x1.toFixed(1), +y1.toFixed(1), +x2.toFixed(1), +y2.toFixed(1), m.label);
  }
  for (const mk of map.markers || []) {
    const x = X(mk.x), y = Y(mk.y), r = 10;
    out += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#111" stroke-width="3.2"/>` +
      `<path d="M${x} ${y - r - 6}V${y - r + 3}M${x} ${y + r - 3}V${y + r + 6}M${x - r - 6} ${y}H${x - r + 3}M${x + r - 3} ${y}H${x + r + 6}" stroke="#111" stroke-width="3"/>`;
    if (mk.label) out += `<text x="${x}" y="${y + r + 22}" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="#222">${esc(mk.label)}</text>`;
  }
  for (const [[x, y], text] of labels) {
    const lines = String(text).split('\n');
    lines.forEach((t, i) => { out += `<text x="${X(x)}" y="${(Y(y) + 6 + (i - (lines.length - 1) / 2) * 20).toFixed(1)}" text-anchor="middle" font-family="Georgia, serif" font-size="17" fill="#333">${esc(t)}</text>`; });
  }
  return { svg: out + '</svg>', width: Math.round(W), height: Math.round(H) };
}

// fontCss: an @font-face rule with the font as a data: URL, since an SVG drawn as a picture can't load fonts itself.
// Browser only: draw an SVG onto a canvas and return base64 PNG (no data: prefix), as book files store it.
export async function svgToPng({ svg, width, height }, { scale = 1, fontCss = '' } = {}) {
  const img = new Image();
  if (fontCss) svg = svg.replace(/(<svg[^>]*>)/, `$1<style>${fontCss}</style>`);
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); // data: works under artifact rules where blob: may not
  {
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not draw the picture.')); img.src = url; });
    try { await img.decode(); } catch { /* already drawn as far as it will be */ } // Safari: let the badges and font inside finish first
    const c = document.createElement('canvas');
    c.width = Math.round(width * scale); c.height = Math.round(height * scale);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const out = await smallPng(g.getImageData(0, 0, c.width, c.height)) ?? c.toDataURL('image/png').split(',')[1]; c.width = c.height = 0; return out;
  }
}

// A palette PNG (up to 256 colours) is a third of the size of the browser's full-colour one for these flat grey pictures.
// Colours are rounded to steps of 8 first; if that still leaves more than 256, returns null and the caller keeps the full-colour PNG.
export async function smallPng({ data, width, height }) {
  if (typeof CompressionStream === 'undefined') return null;
  const index = new Map(), pal = [], px = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    const r = Math.min(255, (data[i] + 4) & ~7), g = Math.min(255, (data[i + 1] + 4) & ~7), b = Math.min(255, (data[i + 2] + 4) & ~7);
    const k = (r << 16) | (g << 8) | b;
    let n = index.get(k);
    if (n === undefined) { if (pal.length >= 256) return null; n = pal.length; index.set(k, n); pal.push(k); }
    px[j] = n;
  }
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width + 1)] = 0; raw.set(px.subarray(y * width, (y + 1) * width), y * (width + 1) + 1); }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const crcT = smallPng.t ??= Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (type, body) => {
    const out = new Uint8Array(12 + body.length), dv = new DataView(out.buffer);
    dv.setUint32(0, body.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(body, 8);
    let c = 0xffffffff; for (let i = 4; i < 8 + body.length; i++) c = crcT[(c ^ out[i]) & 0xff] ^ (c >>> 8);
    dv.setUint32(8 + body.length, (c ^ 0xffffffff) >>> 0); return out;
  };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer); hv.setUint32(0, width); hv.setUint32(4, height); ihdr.set([8, 3, 0, 0, 0], 8);
  const plte = new Uint8Array(pal.length * 3); pal.forEach((k, i) => plte.set([k >> 16, (k >> 8) & 255, k & 255], i * 3));
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  let bin = ''; for (let i = 0; i < all.length; i += 0x8000) bin += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(bin);
}
