// @ts-nocheck
// Same code as the Add a book test model (claude.ai artifact), kept in step with it.
// Pictures for a book file, drawn in Codecii's house style from what the page reads found:
// slot charts from detachment slots, deployment maps from map measurements, and a book's own
// battlefield-role icons (cut from the page, recoloured) with an explainer chart.
import { chartSVG, mapSVG, rolesSVG, roleKey, svgToPng, ROLE_KEYS } from './houseArt';
import { checkBadges, inkOf } from './badges';

const arr = (v) => (Array.isArray(v) ? v : []);
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Cut one icon out of a rendered page: box = [x0, y0, x1, y1] as fractions of the page.
// Trims to the ink, then makes it grey on clear so it sits in a badge like the standard icons.
export function cutIcon(canvas, box, maxSide = 160) {
  const [x0, y0, x1, y1] = box.map(Number);
  if (![x0, y0, x1, y1].every((v) => v >= 0 && v <= 1) || x1 <= x0 || y1 <= y0) return null;
  const W = canvas.width, H = canvas.height, padX = (x1 - x0) * 0.08, padY = (y1 - y0) * 0.08;
  const sx = Math.max(0, Math.floor((x0 - padX) * W)), sy = Math.max(0, Math.floor((y0 - padY) * H));
  const sw = Math.min(W - sx, Math.ceil((x1 - x0 + 2 * padX) * W)), sh = Math.min(H - sy, Math.ceil((y1 - y0 + 2 * padY) * H));
  const px = canvas.getContext('2d').getImageData(sx, sy, sw, sh).data;
  const ink = inkOf(px, sw, sh); // dark ink on light paper, or light on a dark ground
  const lum = (i) => ink.lum[i / 4];
  let minX = sw, minY = sh, maxX = -1, maxY = -1;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (ink[y * sw + x]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (maxX < 0) return null;
  const cw = maxX - minX + 1, ch = maxY - minY + 1, k = Math.min(1, maxSide / Math.max(cw, ch));
  const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(cw * k)); out.height = Math.max(1, Math.round(ch * k));
  const tmp = document.createElement('canvas'); tmp.width = cw; tmp.height = ch;
  const tg = tmp.getContext('2d'), img = tg.createImageData(cw, ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = ((y + minY) * sw + (x + minX)) * 4, o = (y * cw + x) * 4;
    const a = Math.max(0, Math.min(255, Math.round(((ink.light ? lum(i) - 55 : 200 - lum(i))) * 255 / 150))); // soft edge between ink and paper
    img.data[o] = 0x5f; img.data[o + 1] = 0x5f; img.data[o + 2] = 0x5f; img.data[o + 3] = a;
  }
  tg.putImageData(img, 0, 0);
  const og = out.getContext('2d'); og.imageSmoothingQuality = 'high'; og.drawImage(tmp, 0, 0, out.width, out.height);
  const href = out.toDataURL('image/png');
  return { href, data: href.split(',')[1], width: out.width, height: out.height };
}

// merged: from mergePages (rules with detachment.chart, maps, roleKey). army: the book's army name.
// renderPage(pdfPage) → a canvas of that page (only called when the book has its own role icons).
export async function buildPictures(merged, { army, coreIcons, renderPage, fontCss }) {
  const images = [], attach = new Map(), notes = [];
  const add = (ruleName, im) => { images.push(im); attach.set(ruleName, [...(attach.get(ruleName) ?? []), im.id]); };
  const png = (pic) => svgToPng(pic, { fontCss });

  // 1. the book's own battlefield roles
  let roles = [];
  const rk = merged.roleKey;
  if (rk && arr(rk.roles).length) {
    const canvas = await renderPage(rk.pdfPage);
    roles = arr(rk.roles).map((r, i) => {
      const standard = ROLE_KEYS[roleKey(r.standard || r.name)] ?? null;
      const icon = r.box ? cutIcon(canvas, r.box) : null;
      if (!icon) notes.push(`The ${r.name} icon could not be cut from page ${rk.page}; charts use the standard badge for it.`);
      return { name: r.name, standard, order: i + 1, icon };
    });
    canvas.width = canvas.height = 0;
  }
  // each of the book's badges once, under the role it stands for (two keys for one icon would tie every comparison);
  // its own name is kept to write back where the shape check settles a role
  const bookIcons = {}, roleNames = {};
  for (const r of roles) { const k = roleKey(r.standard || r.name); roleNames[k] = r.standard || r.name; if (r.icon) bookIcons[k] = r.icon; }
  const icons = { core: coreIcons, book: Object.keys(bookIcons).length ? bookIcons : undefined };

  if (roles.length) {
    const title = `${army || 'Army'} Battlefield Roles`;
    const pic = rolesSVG(title, roles.map((r) => ({ name: r.name, key: r.standard || r.name })), icons, `Badges from the book's own role table (p.${rk.page}), drawn for Codecii.`);
    add(title, { id: `roles-${slug(army || 'army')}`, kind: 'list-design', caption: `${title} (drawn for Codecii from the book's role table)`, page: String(rk.page), mimeType: 'image/png', width: pic.width, height: pic.height, data: await png(pic) });
  }

  // 2. slot charts: each badge's icon is checked by its shape first (a vision read of small icons is often wrong)
  let fixed = [];
  try { const c = await checkBadges(merged, { icons, renderPage, names: roleNames }); fixed = [...arr(c.chartFixes), ...arr(c.unitFixes).map((f) => `Unit role: ${f}`)]; }
  catch (e) { notes.push(`The badges could not be checked by shape: ${e?.message || e}`); }
  for (const r of merged.rules) {
    const rows = arr(r.detachment?.chart?.rows).map((row) => arr(row).filter((s) => s?.role));
    if (!rows.some((x) => x.length)) continue;
    try { // one bad chart doesn't stop the rest
      const pic = chartSVG({ name: r.name, type: r.category || 'Detachment', rows }, icons);
      add(r.name, { id: `chart-${slug(r.name)}`, kind: 'list-design', caption: `${r.name} slot chart (drawn for Codecii from the book's chart)`, page: r.page != null ? String(r.page) : undefined, mimeType: 'image/png', width: pic.width, height: pic.height, data: await png(pic) });
    } catch (e) { notes.push(`${r.name}: the slot chart could not be drawn (${e?.message || e}).`); }
  }

  // 3. deployment maps
  for (const m of arr(merged.maps)) {
    if (!arr(m.zones).length && !arr(m.measures).length) continue;
    const ruleName = m.name || m.title;
    try {
      const pic = mapSVG(m);
      add(ruleName, { id: `map-${slug(ruleName)}`, kind: 'board-layout', caption: `Deployment Map: ${ruleName}`, page: m.page != null ? String(m.page) : undefined, mimeType: 'image/png', width: pic.width, height: pic.height, data: await png(pic) });
    } catch (e) { notes.push(`${ruleName}: the map could not be drawn (${e?.message || e}).`); }
  }
  return { images, attach, roles, notes, fixed };
}
