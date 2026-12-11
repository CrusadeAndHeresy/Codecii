// Quartermaster lists (.qmlist), read exactly. A .qmlist is an Apple property list holding every unit in the list with all
// its options and how many of each were taken, so units, model counts, wargear and points come straight from the file.
// Quartermaster's Horus Heresy 3.0 templates have their own authors; the Anathema Psykana template is by Chris Curtis, used with permission.
import { nameKey, type Army, type Reading, type ReadUnit } from './army';
import type { Entity } from './model';

/* eslint-disable @typescript-eslint/no-explicit-any */
type PValue = string | number | boolean | PValue[] | { [k: string]: PValue } | null;

// ---------- A small property list reader ----------
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);

export function parsePlist(xml: string): PValue {
  const re = /<(\/?)(dict|array|key|string|real|integer|true|false|date|data)\s*(\/?)>|([^<]+)/g;
  const stack: { kind: 'dict' | 'array'; value: any; key?: string }[] = [];
  let root: PValue = null, text = '', open: string | null = null;
  const put = (v: PValue) => {
    const top = stack[stack.length - 1];
    if (!top) { root = v; return; }
    if (top.kind === 'array') top.value.push(v);
    else if (top.key !== undefined) { top.value[top.key] = v; top.key = undefined; }
  };
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[4] !== undefined) { if (open) text += m[4]; continue; }
    const [, close, tag, self] = m;
    if (tag === 'dict' || tag === 'array') {
      if (self) { put(tag === 'dict' ? {} : []); continue; }
      if (!close) { stack.push({ kind: tag, value: tag === 'dict' ? {} : [] }); continue; }
      const done = stack.pop(); if (done) put(done.value);
      continue;
    }
    if (tag === 'true' || tag === 'false') { if (!close) put(tag === 'true'); continue; }
    if (!close && !self) { open = tag; text = ''; continue; }
    if (self) { if (tag === 'key') { const t = stack[stack.length - 1]; if (t) t.key = ''; } else put(tag === 'string' ? '' : 0); continue; }
    const value = unescape(text); open = null;
    if (tag === 'key') { const t = stack[stack.length - 1]; if (t) t.key = value; }
    else if (tag === 'real' || tag === 'integer') put(+value);
    else put(value);
  }
  return root;
}

export const isQmList = (text: string) => /<plist[\s>]/.test(text.slice(0, 600)) && /<key>Army List Name<\/key>/.test(text);

// ---------- Names Quartermaster uses for units that Codecii names differently ----------
export const QM_UNIT_NAMES: Record<string, string> = {
  'Baneblade Super-Heavy Battle Tank': 'Baneblade',
  'Firewing Enigmatus Cabal': 'Firewing Enigmatii',
  'Sekhmet Terminator Squad': 'Sekhmet Terminator Cabal',
  'Reaver Squad': 'Reaver Attack Squad',
  'Caladius Annihilator Grav-Tank': 'Caladius Grav-tank',
  'Tarantula Section': 'Tarantula Sentry Gun',
  ...Object.fromEntries(['Beasts', 'Behemoth', 'Brutes', 'Harbinger', 'Harriers', 'Hierarch', 'Sovereign', 'Swarms'].map((n) => [n, `Ruinstorm Daemon ${n}`])),
};

// ---------- Reading a list ----------
interface Line { count?: number; text: string; pts: number }
// The options taken in a list of option groups. An item taken by every model has no count: it costs once per model.
function taken(groups: any, size: number, parent?: string): Line[] {
  const out: Line[] = [];
  for (const g of groups ?? []) for (const it of g ?? []) {
    if (!it || typeof it !== 'object' || !it.Name) continue;
    let c: number | undefined = typeof it.Count === 'number' ? it.Count : undefined;
    const every = c === undefined && it.Equipped === true;
    if (!c && !every) continue;
    const n = every ? size : c!;
    const name = parent ? `${parent} (${it.Name})` : String(it.Name);
    const subs = taken(it.Options, size);
    const lists = picked(it['Magic Items']);
    const pts = (it.Points ?? 0) * n + subs.reduce((t, x) => t + x.pts, 0) + lists.reduce((t, x) => t + x.pts, 0);
    // a choice inside an item ("Crozius Arcanum" → axe) is written as "Crozius Arcanum (axe)", as list apps print it
    const choice = subs.length === 1 && !subs[0].text.includes('(') && !lists.length && (it.Points ?? 0) === 0 && n === 1;
    // "mixed weapons" taken as several plain choices: "mixed weapons (chainsword, chainaxe)"
    const mixed = subs.length > 1 && !lists.length && (it.Points ?? 0) === 0 && subs.every((x) => !x.text.includes('('));
    if (choice) out.push({ count: undefined, text: `${name} (${subs[0].text})`, pts });
    else if (mixed) out.push({ count: undefined, text: `${name} (${subs.map((x) => x.text).join(', ')})`, pts });
    // an option that only opens a list ("Legion Officer Wargear") is shown as what was picked from it
    else if (lists.length && (it.Points ?? 0) === 0) out.push(...subs, ...lists);
    else {
      out.push({ count: every ? undefined : n, text: name, pts: (it.Points ?? 0) * n });
      out.push(...subs, ...lists);
    }
  }
  return out;
}
// items chosen from a named list: "Prime Advantage: Teleport Transponders", a weapon from "Legion Pistols"
const picked = (mis: any): Line[] => (mis ?? []).flatMap((mi: any) => (mi?.Items ?? []).map((x: any) => ({ text: String(x.Name), pts: x.Points ?? 0 })));

const fmt = (l: Line) => (l.count && l.count > 1 ? `${l.count}× ${l.text}` : l.text);
// "Hull (Front) Mounted twin lascannon" → "twin lascannon"; "2 heavy flamers" keeps its count; "bolter & bolt pistol" → two items
const clean = (s: string) => s.replace(/^(?:\d+\s+)?(?:hull(?:\s*\((?:front|rear|left|right)\))?|sponson|turret|pintle|centreline(?:\s*\([^)]*\))?|co-axial(?:\s*\([^)]*\))?|front|rear|boresight|arm|carapace)\s+mounted\s+/i, (m) => (/^\d+/.test(m) ? m.match(/^\d+/)![0] + ' ' : ''))
  .split(/\s*&\s*/).join(', ');

export function readQmList(text: string): Reading {
  const d: any = parsePlist(text);
  if (!d || typeof d !== 'object' || !d['Army List Name']) throw new Error('This is not a Quartermaster list.');
  const units: ReadUnit[] = [];
  const notes: string[] = [];
  let legion: string | undefined, allegiance: string | undefined;
  const pts = { sum: 0 };

  const unit = (u: any, slot: string) => {
    if (u.Name === 'Traits') {
      for (const g of u.Magic ?? []) for (const it of g ?? []) if (it?.Count) {
        if (/^(loyalist|traitor)$/i.test(it.Name)) allegiance = it.Name; else legion = it.Name;
      }
      return;
    }
    // a unit chosen per Legion ("Inductii Squad" → "Space Wolves Inductii Squad") keeps its real entry under "Attached Units"
    const real = (u['Attached Units'] ?? [])[0] ?? u;
    const size = real.Size ?? 0;
    const lines: Line[] = [];
    const command = taken(real.Command, 1);
    // sergeants and champions: "Thegn: great frost blade"
    const cmdLines: string[] = [];
    let cmdModels = 0;
    for (const g of real.Command ?? []) for (const it of g ?? []) if (it?.Count) {
      if (it.Name !== real.Name) cmdModels += it.Count;   // an entry named like the unit is the unit's own upgrade, not a model
      const own = [...taken(it.Options, it.Count), ...picked(it['Magic Items'])];
      if (it.Name !== real.Name) cmdLines.push(own.length ? `${it.Name}: ${own.map((l) => clean(fmt(l))).join(', ')}` : it.Name);
      else cmdLines.push(...own.map((l) => clean(fmt(l))));
    }
    lines.push(...taken(real.Equipment, size), ...picked(real['Magic Items']));
    const mounts = taken(real.Mount, size || 1);
    const p = (real.Points ?? 0) * size + command.reduce((t, l) => t + l.pts, 0) + lines.reduce((t, l) => t + l.pts, 0) + mounts.reduce((t, l) => t + l.pts, 0);
    pts.sum += p;
    // a mount changes which entry it is: "Praetor" on a jump pack is "Praetor with Jump Pack"; on a bike or jetbike, "Mounted Praetor"
    let name = String(real.Name);
    const mount = mounts[0]?.text;
    if (mount && /jump pack/i.test(mount)) name = `${name} with Jump Pack`;
    else if (mount && /outrider|bike|jetbike|steed|mount|on /i.test(mount)) name = `Mounted ${name}`;
    name = QM_UNIT_NAMES[name] ?? name;
    const details = [...lines.map((l) => clean(fmt(l))), ...cmdLines, ...mounts.slice(1).map((l) => clean(fmt(l)))].filter(Boolean);
    units.push({ slot, legion, name, models: Math.max(1, size + cmdModels), countSrc: 'list', pts: p, details });
  };

  // detachments hold their own role slots; the army's top-level roles are only used when there are no detachments
  const tops: any[] = d.Organisation ?? [];
  const dets = tops.flatMap((t) => t.Detachments ?? []);
  if (dets.length) {
    for (const t of tops) for (const u of t.Units ?? []) if (u?.Name === 'Traits') unit(u, '');
    for (const det of dets) for (const cls of det.Organisation ?? []) for (const u of cls.Units ?? []) unit(u, cls.Class);
  } else for (const cls of tops) for (const u of cls.Units ?? []) unit(u, cls.Class);
  // the Legion is only known once Traits is read: give it to every unit
  for (const u of units) u.legion = legion;
  if (allegiance || legion) notes.push([allegiance, legion].filter(Boolean).join(', '));
  if (d.Notes) notes.push(String(d.Notes));
  return { name: String(d['Army Name'] || d['Army List Name']), system: d.System ? String(d.System) : undefined, source: 'quartermaster', units, check: { total: null, sum: pts.sum, notes } };
}

// Codecii names a Legion's own units with the Legion in front ("Space Wolves Speaker of the Dead"); Quartermaster doesn't.
export function preferLegionNames(reading: Reading, unitNames: string[]): Reading {
  const have = new Set(unitNames.map((n) => n.toLowerCase()));
  return { ...reading, units: reading.units.map((u) => (u.legion && !have.has(u.name.toLowerCase()) && have.has(`${u.legion} ${u.name}`.toLowerCase()) ? { ...u, name: `${u.legion} ${u.name}` } : u)) };
}

// ---------- Owner check: how well a Quartermaster list matched the library ----------
export function matchReport(army: Army, entities: Map<string, Entity>, sure: number): string[] {
  const out: string[] = [];
  const off: string[] = [], unsure: string[] = [], items: string[] = [], close: string[] = [];
  for (const u of army.units) {
    if (!u.entityId) off.push(u.listName);
    else if ((u.matchScore ?? 1) < sure) unsure.push(`${u.listName} → ${entities.get(u.entityId)?.name ?? '?'} (${Math.round((u.matchScore ?? 0) * 100)}%)`);
    for (const c of u.copies) for (const g of c.gear) {
      const where = `${g.forModel ? `${g.forModel}, ` : ''}${u.listName}`;
      if (g.kind === 'text') items.push(`${g.name} (${where})`);
      // matched only by being close ("frost blade" → "Great frost blade"): worth a look
      const e = g.kind === 'weapon' && g.entityId ? entities.get(g.entityId) : undefined;
      if (e && ![e.name, ...(e.aliases ?? [])].some((n) => nameKey(n) === nameKey(g.name))) close.push(`${g.name} → ${e.name} (${where})`);
    }
  }
  const n = army.units.length, ok = n - off.length - unsure.length;
  out.push(`Quartermaster check: ${ok} of ${n} units matched${unsure.length ? `, ${unsure.length} to confirm` : ''}${off.length ? `, ${off.length} not found` : ''}. Points from the file: ${army.sum ?? 0}.`);
  if (off.length) out.push(`Units not in the library: ${off.join('; ')}.`);
  if (unsure.length) out.push(`Check these unit matches: ${unsure.join('; ')}.`);
  if (close.length) out.push(`Wargear matched to a different name, check: ${[...new Set(close)].join('; ')}.`);
  out.push(items.length ? `Wargear not in the library: ${[...new Set(items)].join('; ')}.` : 'Every other item of wargear matched the library exactly.');
  return out;
}
