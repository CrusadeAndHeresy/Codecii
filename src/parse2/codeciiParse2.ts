// @ts-nocheck
// Same code as the Add a book test model (claude.ai artifact), kept in step with it.
// Codecii book reading, version 2: three passes plus checks in code.
//  1. Book sheet: one call over the text of every page records the army, the exact spelling of every unit, weapon, list,
//     rule and detachment, which pages carry slot charts or role icons, and which units of the base army it changes.
//  2. Pages: each page picture + its text + the sheet + the base army reference → that page's entries, with the detail a
//     list builder needs (role, cost, options with limits, weapon lists, detachment slots, amendment targets).
//  3. Book check: one call over the merged result and the code checks → fixes (renames, list prices, links), applied here.
// The same prompts are meant to run on the server in the real app.

const arr = (v) => (Array.isArray(v) ? v : []);
export const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9()+]+/g, ' ').trim();
const key = (s) => norm(s).replace(/\s*\([^)]*\)\s*$/, '').trim();

export const ROLES = ['High Command', 'Command', 'Retinue', 'Elites', 'Heavy Assault', 'Troops', 'Support', 'War-engine', 'Transport', 'Heavy Transport', 'Recon', 'Fast Attack', 'Armour', 'Lord of War'];
export const CATEGORIES = ['Core Rule', 'Special Rule', 'Weapon Trait', 'Wargear', 'Model Type', 'Model Sub-Type', 'Primary Detachment', 'Auxiliary Detachment', 'Apex Detachment', 'Rite of War', 'Mission', 'Mission Special Rule', 'Deployment Map', 'Psychic Power', 'Warlord Trait', 'Reaction'];

// The JSON object in a reply: inside a ```json fence if there is one, otherwise the first balanced {…}, so words with
// braces before or after it don't spoil it.
export function readJson(text) {
  const raw = String(text);
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const s = fenced && fenced[1].includes('{') ? fenced[1] : raw;
  let cut = false;
  // try each { in turn: the first one that opens a whole, valid object is the reply
  for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) { end = i; break; }
    }
    if (end < 0) { cut = true; continue; }
    try { return JSON.parse(s.slice(start, end + 1)); } catch { /* words in braces, not the reply: try the next { */ }
  }
  throw new Error(cut ? 'The reply\'s JSON was cut off.' : 'The reply had no JSON in it.');
}

// ---------- the base army, from a Quartermaster template, as a short reference ----------
export function baseReference(template) {
  const units = [], detachments = [], rules = new Set();
  for (const o of template.Organisation ?? []) for (const u of o.Units ?? []) {
    if (/Detachment/.test(o.Class)) { detachments.push({ name: u.Name, kind: o.Class }); continue; }
    const models = [u.Name, ...(u.Command ?? []).flat().filter((c) => c && !c.Prerequisite).map((c) => c.Name)];
    units.push({ name: u.Name, role: o.Class, perModel: num(u.Points), size: [u['Minimum Size'] ?? 1, u['Maximum Size'] ?? 1], models, rules: u['Special Rules'], stats: u.Stats });
    for (const part of String(u['Special Rules'] ?? '').split(';').slice(1, 2)) for (const r of part.split(',')) if (r.trim()) rules.add(r.trim());
  }
  return { army: template['Army List Name'], units, detachments, rules: [...rules] };
}
const num = (v) => (v && typeof v === 'object' && '__real__' in v ? v.__real__ : v);

// ---------- pass 1: the book sheet ----------
export function sheetPrompt({ title, system, edition, faction, ref, pages }) {
  return `You are preparing to read a tabletop wargame book, "${title}" (${system} ${edition}), into Codecii, a private rules library.
Below is the text of every page (it may contain recognition errors). ${ref.army ? `It changes or adds to the army "${ref.army}", whose units are:
${ref.units.map((u) => `- ${u.name} (${u.role}; models: ${u.models.join(', ')})`).join('\n')}` : 'It is a whole army list of its own.'}
${faction ? `The book's army is "${faction}".` : 'The book covers the whole game, not one army: use null for "army" unless the book is clearly one army.'}

Reply with ONLY one JSON object, no other words:
{"army": the army name to use everywhere, or null,
 "published": the book's own date (a printed publication, version or "last updated" date) as YYYY-MM-DD, or null if none is printed,
 "version": the version printed (e.g. "1.3"), or null,
 "units": [{"name": exactly as printed (the most common spelling), "role": one of ${ROLES.map((r) => `"${r}"`).join(', ')} or null if not shown, "page": n, "basedOn": a base army unit it is a version of, or null}],
 "weapons": [{"name", "page"}], "lists": [{"name": a named weapon or wargear list such as "Anathema Melee Weapons", "page"}],
 "rules": [{"name", "page"}] (rules this book defines, not ones it only mentions), "mentioned": [rule names used but not defined here],
 "detachments": [{"name", "page", "unlockedBy": unit name or null}],
 "amends": [base army units this book changes, spelled as in the base army list above],
 "otherUnits": [units from other armies the book names, such as a transport],
 "spellings": [{"use": the spelling to use, "also": [other spellings found]}],
 "iconPages": [page numbers that show slot charts, role icons, deployment maps or other information only in pictures],
 "examples": [{"name": an example army or detachment printed in the book, "page", "points": its printed total or null}],
 "exampleOnly": [names of units, weapons or wargear that appear only in worked examples explaining rules, not for players to use]}

${pages.map((p) => `=== PDF page ${p.n} ===\n${String(p.text).slice(0, 3500)}`).join('\n')}`;
}

// ---------- pass 2: one page ----------
export function pagePrompt2({ title, system, edition, sheet, ref, pdfPage, text, focus }) {
  const names = (xs) => arr(xs).map((x) => x.name ?? x).join('; ');
  return `You are reading one page of "${title}" (${system} ${edition}) so it can go into Codecii, a private rules library, and later into list-building apps.
This is page ${pdfPage} of the PDF. The picture of the page is attached: read the icons on it (battlefield role icons, slot charts) as well as the text.${arr(focus).length ? `\nThis page was read before and these were missed; make sure they are in your reply: ${arr(focus).join('; ')}.` : ''}
${sheet.army ? `Army: "${sheet.army}".` : 'This book covers the whole game: give "faction" only to rules and entries that clearly belong to one army.'} Use these exact spellings (from a read of the whole book):
Units: ${names(sheet.units)}
Weapons: ${names(sheet.weapons)}
Lists: ${names(sheet.lists)}
Rules defined in this book: ${names(sheet.rules)}
Detachments: ${names(sheet.detachments)}
${arr(sheet.spellings).map((s) => `"${s.use}" also appears as ${arr(s.also).map((a) => `"${a}"`).join(', ')}`).join('\n')}
${ref.army ? `Base army "${ref.army}" (this book changes it): ${ref.units.map((u) => `${u.name} [${u.role}]`).join('; ')}` : 'This book is a whole army list of its own (no base army).'}

Reply with ONLY one JSON object, no other words:
{"page": "<printed page number or \\"pdf ${pdfPage}\\">", "rules": [], "entities": [], "lists": [], "amendments": [], "maps": [], "roleKey": null, "examples": [], "unreadable": []}
Empty arrays when the page has no game rules (cover, contents, art, story text).

rules: {"name", "category": one of ${CATEGORIES.map((c) => `"${c}"`).join(', ')}, "section", "phase",
  "parameters": [{"name":"X","kind":"number|roll|distance|text"}] only for a bracketed value,
  "summary": the complete effect in your own words with every number, condition and exception (never copy the book's sentences), "fullText": "",
  "faction", "related": [rules it names], "limits": {"perArmy": number or null, "attachesTo": what it may join or null, "replaces": what it replaces or null, "onlyIf": condition or null},
  "detachment": for a detachment only: {"slots": [{"role", "count", "only": [unit names allowed, or empty]}], "unlockedBy": [unit names], "replaces": text or null,
    "chart": {"rows": [[{"role": the role the badge shows, "prime": true if it is a Prime slot (spikes round the badge), "box": [x0, y0, x1, y1] the badge alone, spikes included, as fractions of the page picture's width and height}]]} the slot badges in the printed chart, row by row, left to right},
  "continued": true if it runs over a page}

entities: one per unit, weapon or piece of wargear (also small items such as a narthecium or a jetbike):
 unit: {"name", "type": "unit", "faction", "role": battlefield role from the icon or text, "roleIcon": [x0, y0, x1, y1] the round battlefield role badge by the unit's name, as fractions of the page picture, or null, "unitType", "subTypes": [],
  "composition": as printed, "cost": {"base": points for the unit as it comes, "models": number of models it comes with, "extra": [{"model", "points": each, "max": how many more}]},
  "profiles": [{"names": [model names exactly as printed], "stats": {label: value as printed}, "unitType", "subTypes": [], "rules": [], "wargear": []}],
  "rules": [unit special rules as printed with values], "wargear": [what the unit carries as it comes],
  "options": [{"model": which model may take it (or "any"), "replaces": [items given up, or empty], "choices": [{"name", "points"} or {"list": a list name, "points": null}],
    "limit": "one" | "up to N" | "any" | "all" | "one per N models", "sameForAll": true/false, "countsAsModel": true/false, "text": the option in your own words}],
  "uncertain": [fields you could not read for sure or took from an icon], "continued": true if it runs over a page}
 weapon: {"name", "type": "weapon", "faction", "profiles": [{"mode": mode name or null, "stats": {label: value as printed, e.g. R, FP, RS, AP, D, or IM, AM, SM for melee}, "rules": []}],
  "rules": [], "lists": [{"list", "points"}]}  A weapon with modes or combi parts is ONE entry with one profile per mode, never separate entries.
 wargear: {"name", "type": "wargear", "faction", "summary": what it does in your own words, "lists": [{"list", "points"}]}

maps: one per deployment map printed on the page, measured so it can be redrawn: {"name": the mission or map it belongs to, "title": the heading printed over it or null, "page",
  "width": board width in inches, "depth": board depth in inches, all positions in inches from the top-left corner, y going down:
  "zones": [{"label": text printed in it or null, "shape": "rect", "x", "y", "w", "h"} | {"label", "shape": "poly", "points": [[x,y],...]} | {"shape": "circle", "x", "y", "r", "clear": true if it is cut out of a zone}],
  "lines": [{"points": [[x,y],[x,y]], "style": "dotted" | "solid"}] (centre lines and other printed lines),
  "markers": [{"kind": "objective", "x", "y", "label": or null}],
  "measures": [{"from": [x,y], "to": [x,y], "label": as printed, e.g. "12\""}] (every printed measurement arrow except the board's own width and depth)}
roleKey: only when the page prints the book's own battlefield role icons (used instead of the standard ones): {"title": as printed, "text": what it says in your own words,
  "roles": [{"name": as printed under the icon, "standard": the closest standard role (${ROLES.map((r) => `"${r}"`).join(', ')}, "Warlord") or null, "box": [x0, y0, x1, y1] the icon alone, without its label, as fractions of the page picture's width and height}] in printed order}
lists: [{"name": a named list, "items": [{"name", "points"}]}] when the page prints a list.
amendments (the book changing a unit of the base army or another book): {"target": {"unit": spelled as in the base army, "book": book named or null},
  "change": "replace" | "add" | "remove", "part": "rules" | "options" | "composition" | "wargear" | "stats" | "points" | "other", "text": the change in your own words, "page"}

Worked examples are not entries: a unit, weapon or profile shown only to explain a rule ("for example…", an example box, a diagram, a sample datasheet in the core rules) goes in "examples" on the reply, not in "entities" or "lists". Only units, weapons and wargear the book gives for players to use (army list entries, datasheets, armouries, weapon tables) are entries.
Never invent a name, number or icon reading. If unsure, say so in "uncertain" or "unreadable".
Text found on the page (may contain recognition errors; the picture is right when they disagree):
"""
${String(text || '').slice(0, 12000)}
"""`;
}

// ---------- merging pages ----------
// empty: nothing, an empty string or list, or an object whose every value is empty ({ base: null, models: null, extra: [] })
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)
  || (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(isEmpty));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== 'continued' && !isEmpty(v)));
// a later page's object fills in what an earlier page left out, and doesn't blank what it had
const fillIn = (a, b) => (a && typeof a === 'object' && b && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b) ? { ...a, ...clean(b) } : (isEmpty(b) ? a : b));
const uniqBy = (xs, f) => { const seen = new Set(); return arr(xs).filter((x) => { const k = f(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
// "Burna (Ranged)" and "Burna (Melee)" are two modes of one weapon, not one entry spelled two ways: keep them apart until mergeModes joins them
const entKey = (n) => (MODE.test(String(n)) ? norm(n) : key(n));
const union = (a, b) => [...new Set([...arr(a), ...arr(b)])];
export function mergePages(pages, sheet) {
  const canon = new Map();   // every known variant spelling → the sheet's spelling
  for (const s of arr(sheet?.spellings)) for (const a of arr(s.also)) canon.set(norm(a), s.use);
  const fix = (n) => canon.get(norm(n)) ?? n;
  const rules = new Map(), ents = new Map(), lists = new Map(), maps = new Map(), amendments = [], unreadable = [], examples = new Set();
  let roleKey = null;
  for (const p of pages) {
    const page = p.page != null ? String(p.page) : String(p.pdfPage);
    for (const r0 of arr(p.rules)) {
      if (!r0?.name) continue;
      const r = { ...r0, name: fix(r0.name), page: r0.page ?? page };
      if (r.detachment?.chart) r.detachment = { ...r.detachment, chart: { ...r.detachment.chart, pdfPage: p.pdfPage } }; // badges are checked on this page later
      const k = key(r.name), was = rules.get(k);
      if (!was) rules.set(k, r);
      else rules.set(k, { ...was, ...clean(r), detachment: fillIn(was.detachment, r.detachment), limits: fillIn(was.limits, r.limits), summary: [was.summary, r.summary].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' '), related: union(was.related, r.related), page: was.page });
    }
    const shown = new Set([...arr(p.examples), ...arr(sheet?.exampleOnly)].map((x) => key(x?.name ?? x)));
    for (const e0 of arr(p.entities)) {
      if (!e0?.name || !e0.type) continue;
      if (e0.example || shown.has(key(e0.name))) { examples.add(e0.name); continue; } // only there to explain a rule
      const e = { ...e0, name: fix(e0.name), page: e0.page ?? page, ...(e0.roleIcon ? { roleIcon: { box: e0.roleIcon, pdfPage: p.pdfPage } } : {}), wargear: arr(e0.wargear).map(fix), rules: arr(e0.rules).map(fix),
        profiles: arr(e0.profiles).map((p) => ({ ...p, wargear: arr(p.wargear).map(fix), rules: arr(p.rules).map(fix) })),
        options: arr(e0.options).map((o) => ({ ...o, replaces: arr(o.replaces).map(fix), choices: arr(o.choices).map((c) => (c.list ? { ...c, list: fix(c.list) } : { ...c, name: fix(c.name) })) })) };
      const k = `${entKey(e.name)}|${e.type}`, was = ents.get(k);
      if (!was) { ents.set(k, e); continue; }
      ents.set(k, { ...was, ...clean(e), cost: fillIn(was.cost, e.cost), profiles: mergeProfiles(was.profiles, e.profiles), rules: union(was.rules, e.rules), wargear: union(was.wargear, e.wargear),
        options: uniqBy([...arr(was.options), ...arr(e.options)], (o) => key(JSON.stringify([o.model, o.replaces, arr(o.choices).map((c) => c.name ?? c.list)]))),
        lists: uniqBy([...arr(was.lists), ...arr(e.lists)], (x) => key(x?.list)), uncertain: union(was.uncertain, e.uncertain), page: was.page });
    }
    for (const l of arr(p.lists)) {
      if (!l?.name) continue;
      const k = key(fix(l.name)), was = lists.get(k) ?? { name: fix(l.name), items: [] };
      for (const it of arr(l.items)) if (it?.name && !was.items.some((x) => key(x.name) === key(fix(it.name)))) was.items.push({ name: fix(it.name), points: it.points ?? null });
      lists.set(k, was);
    }
    for (const a of arr(p.amendments)) if (a?.target?.unit && !amendments.some((x) => key(x.target.unit) === key(a.target.unit) && key(x.text) === key(a.text))) amendments.push({ ...a, page: a.page ?? page });
    for (const mp of arr(p.maps)) { const n = fix(mp?.name || mp?.title || ''); if (n && !maps.has(key(n))) maps.set(key(n), { ...mp, name: n, page: mp.page ?? page }); }
    if (!roleKey && arr(p.roleKey?.roles).length) roleKey = { ...p.roleKey, page, pdfPage: p.pdfPage };
    for (const u of arr(p.unreadable)) unreadable.push(`page ${page}: ${u}`);
  }
  // weapons and wargear that say they belong to a list join it
  for (const e of ents.values()) for (const m of arr(e.lists)) {
    if (!m?.list) continue;
    const k = key(fix(m.list)), was = lists.get(k) ?? { name: fix(m.list), items: [] };
    if (!was.items.some((x) => key(x.name) === key(e.name))) was.items.push({ name: e.name, points: m.points ?? null });
    lists.set(k, was);
  }
  return { rules: [...rules.values()], entities: [...ents.values()], lists: [...lists.values()], maps: [...maps.values()], roleKey, amendments, unreadable, examples: [...examples] };
}
function mergeProfiles(a, b) {
  const out = [...arr(a)];
  for (const p of arr(b)) if (!out.some((q) => JSON.stringify(q.names ?? q.mode) === JSON.stringify(p.names ?? p.mode))) out.push(p);
  return out;
}

// ---------- checks in code (no AI) ----------
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function codeChecks(m, sheet, ref) {
  const out = [];
  const units = m.entities.filter((e) => e.type === 'unit');
  const factions = [...new Set(m.entities.map((e) => e.faction).filter(Boolean))];
  if (factions.length > 1) out.push({ kind: 'army', text: `The army is named ${factions.length} ways: ${factions.join(', ')}.` });
  const all = [...m.entities.map((e) => ({ n: e.name, t: e.type })), ...m.rules.map((r) => ({ n: r.name, t: 'rule' }))];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = key(all[i].n), b = key(all[j].n);
    if (a !== b && a.length > 5 && lev(a, b) <= 2) out.push({ kind: 'spelling', text: `Two spellings? "${all[i].n}" and "${all[j].n}".`, a: all[i].n, b: all[j].n });
  }
  for (const u of units) {
    if (!u.role) out.push({ kind: 'role', text: `${u.name} has no battlefield role.`, unit: u.name });
    if (!u.cost || typeof u.cost.base !== 'number') out.push({ kind: 'cost', text: `${u.name} has no points as a number.`, unit: u.name });
    if (!arr(u.profiles).length) out.push({ kind: 'profile', text: `${u.name} has no stat line.`, unit: u.name });
    const own = new Set(String(u.name).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !['cadre', 'squad', 'unit', 'covenant', 'retinue', 'coven'].includes(w)));
    const odd = arr(u.profiles).flatMap((p) => arr(p.names)).filter((n) => own.size && ![...own].some((w) => String(n).toLowerCase().includes(w)) && ![u.composition, ...arr(u.options).map((o) => o.text)].some((t) => String(t ?? '').toLowerCase().includes(String(n).toLowerCase())));
    if (odd.length) out.push({ kind: 'profile', text: `${u.name} has profile lines named ${odd.join(', ')}: check against the book.`, unit: u.name });
    for (const w of arr(u.wargear)) {
      const k = key(w);
      if (!m.entities.some((e) => e.type !== 'unit' && key(e.name) === k) && !m.lists.some((l) => key(l.name) === k)) (out.elsewhere ??= new Map()).set(w, [...(out.elsewhere?.get(w) ?? []), u.name]);
    }
    for (const o of arr(u.options)) for (const c of arr(o.choices)) {
      if (c.list && !m.lists.some((l) => key(l.name) === key(c.list))) out.push({ kind: 'list', text: `${u.name} can take from "${c.list}", but that list isn't captured.`, unit: u.name });
    }
  }
  // the same item priced differently in a list and on a unit is fine (a unit can override), but worth knowing
  for (const l of m.lists) for (const it of l.items) if (it.points == null) out.push({ kind: 'price', text: `"${it.name}" in ${l.name} has no price.` });
  // items carried but not described in this book: fine when they're core wargear or from another book, so one line, not a problem each
  if (out.elsewhere?.size) out.push({ kind: 'wargear', text: `Carried but not described in this book (fine if they're in the core rules or another book): ${[...out.elsewhere].map(([w, us]) => `${w} (${us.join(', ')})`).join('; ')}.` });
  delete out.elsewhere;
  const defined = new Set([...m.rules.map((r) => key(r.name)), ...ref.rules.map(key)]);
  const used = new Set(units.flatMap((u) => [...arr(u.rules), ...arr(u.profiles).flatMap((p) => arr(p.rules))]).map(key));
  const missing = [...used].filter((r) => r && !defined.has(r));
  if (missing.length) out.push({ kind: 'rules', text: `Rules used but not defined here or in the base army: ${missing.join(', ')}. They may be core rules or in another book.` });
  const base = new Set(ref.units.map((u) => key(u.name)));
  if (ref.army) for (const a of m.amendments) if (!base.has(key(a.target.unit))) out.push({ kind: 'amend', text: `A change aims at "${a.target.unit}", which isn't in ${ref.army}${a.target.book ? ` (it names ${a.target.book})` : ''}.` });
  for (const o of arr(sheet?.otherUnits)) out.push({ kind: 'other', text: `The book names ${o}, from another army: it has to come with the export.` });
  return out;
}

// ---------- pass 3: book check ----------
export function checkPrompt({ title, sheet, merged, checks }) {
  const compact = {
    units: merged.entities.filter((e) => e.type === 'unit').map((u) => ({ name: u.name, role: u.role, cost: u.cost, models: arr(u.profiles).flatMap((p) => arr(p.names)), wargear: u.wargear, options: arr(u.options).map((o) => ({ model: o.model, replaces: o.replaces, choices: o.choices, limit: o.limit })) })),
    weapons: merged.entities.filter((e) => e.type !== 'unit').map((e) => e.name),
    lists: merged.lists, rules: merged.rules.map((r) => r.name),
  };
  return `You are checking a draft of "${title}" read page by page into Codecii. Fix it as a whole book.
Book sheet (from a read of every page): ${JSON.stringify({ army: sheet.army, spellings: sheet.spellings, lists: sheet.lists })}
Problems found by checks in code:
${checks.map((c) => `- ${c.text}`).join('\n') || '- none'}
Draft:
${JSON.stringify(compact)}

Reply with ONLY one JSON object, no other words:
{"army": the one army name,
 "rename": [{"from": a name as it appears in the draft, "to": the correct spelling}],
 "roles": [{"unit", "role"}] only where you are confident from the draft,
 "lists": [{"name", "items": [{"name", "points"}]}] lists to complete from the units' options and weapon entries (list price; a unit's own price for the same item is an override and stays on the unit),
 "links": [{"unit", "wargear": as the unit lists it, "entry": the weapon or wargear entry it means}],
 "notes": [short notes on anything you could not settle]}
Never invent a name or a number.`;
}
export function applyFixes(m, fx) {
  const map = new Map(arr(fx?.rename).filter((r) => r?.from && r?.to).map((r) => [key(r.from), r.to]));
  const ren = (n) => (n == null ? n : map.get(key(n)) ?? n);
  const army = fx?.army;
  const renOption = (o) => ({ ...o, replaces: arr(o.replaces).map(ren), choices: arr(o.choices).map((c) => (c.list ? { ...c, list: ren(c.list) } : { ...c, name: ren(c.name) })) });
  // each entry keeps the name it had, so an entry renamed onto another records the old name as an alias
  const ents = m.entities.map((e) => ({ ...e, was: e.name, name: ren(e.name), faction: army && e.faction ? army : e.faction, wargear: arr(e.wargear).map(ren), rules: arr(e.rules).map(ren),
    options: arr(e.options).map(renOption), profiles: arr(e.profiles).map((p) => ({ ...p, wargear: arr(p.wargear).map(ren), rules: arr(p.rules).map(ren) })) }));
  for (const r of arr(fx?.roles)) { const u = ents.find((e) => e.type === 'unit' && key(e.name) === key(r.unit)); if (u && !u.role) u.role = r.role; }
  const lists = m.lists.map((l) => ({ ...l, name: ren(l.name), items: l.items.map((it) => ({ ...it, name: ren(it.name) })) }));
  for (const l of arr(fx?.lists)) {
    const was = lists.find((x) => key(x.name) === key(ren(l.name)));
    if (was) for (const it of arr(l.items)) { const have = was.items.find((x) => key(x.name) === key(ren(it.name))); if (have) { if (have.points == null) have.points = it.points; } else was.items.push({ name: ren(it.name), points: it.points ?? null }); }
    else lists.push({ name: ren(l.name), items: arr(l.items).map((it) => ({ name: ren(it.name), points: it.points ?? null })) });
  }
  for (const k of arr(fx?.links)) {
    const u = ents.find((e) => e.type === 'unit' && key(e.name) === key(k.unit));
    if (!u) continue;
    const swap = (w) => (key(w) === key(k.wargear) ? k.entry : w);
    u.wargear = arr(u.wargear).map(swap); u.profiles = u.profiles.map((p) => ({ ...p, wargear: arr(p.wargear).map(swap) }));
  }
  // merge entries that the renames made identical
  const byKey = new Map();
  for (const e of ents) {
    const k = `${entKey(e.name)}|${e.type}`, was = byKey.get(k);
    const olds = [e.was !== e.name ? e.was : null];
    byKey.set(k, was ? { ...was, ...clean(e), cost: fillIn(was.cost, e.cost), profiles: mergeProfiles(was.profiles, e.profiles), rules: union(was.rules, e.rules), wargear: union(was.wargear, e.wargear), aliases: union(was.aliases, olds.filter(Boolean)) }
      : { ...e, aliases: union(e.aliases, olds.filter(Boolean)) });
  }
  const entities = [...byKey.values()].map(({ was, ...e }) => e);
  const rules = m.rules.map((r) => ({ ...r, name: ren(r.name), related: arr(r.related).map(ren),
    detachment: r.detachment ? { ...r.detachment, unlockedBy: arr(r.detachment.unlockedBy).map(ren), slots: arr(r.detachment.slots).map((sl) => ({ ...sl, only: arr(sl.only).map(ren) })) } : r.detachment }));
  return { ...m, army: army || m.army, rules, entities, lists, amendments: m.amendments.map((a) => ({ ...a, target: { ...a.target, unit: ren(a.target.unit) } })), notes: arr(fx?.notes) };
}

// ---------- the Codecii book file ----------
export function bookFile(meta, m, pics) {
  const source = { title: meta.title, kind: meta.kind, isCore: meta.kind === 'rulebook', ...(meta.version ? { version: String(meta.version) } : {}), published: meta.published };
  if (meta.addon) source.addon = meta.addon;
  const toStats = (s) => s ?? undefined;
  return {
    format: 'rules-library/v1', system: { name: meta.system }, edition: { name: meta.edition }, source,
    rules: [...m.rules, ...extraRules(m, pics)].map((r) => clean({ ...r, extractedBy: 'claude', status: 'unverified', fullText: undefined, parameters: arr(r.parameters).filter((x) => x?.name), related: arr(r.related),
      images: picsFor(pics, r.name), detachment: r.detachment ? clean({ ...r.detachment, chart: undefined }) : undefined })),
    images: pics?.images?.length ? pics.images.map((im) => clean(im)) : undefined,
    // the book's own battlefield roles: Codecii shows these badges for the army instead of the standard ones
    roles: pics?.roles?.length ? pics.roles.map((r) => clean({ name: r.name, standard: r.standard, order: r.order, icon: r.icon ? { mimeType: 'image/png', width: r.icon.width, height: r.icon.height, data: r.icon.data } : undefined })) : undefined,
    amendments: m.amendments.map((a) => clean({ rule: a.target.unit, type: a.change === 'remove' ? 'delete' : a.change === 'add' ? 'insert' : 'replace', text: a.text, page: a.page })),
    entities: m.entities.map((e) => {
      const points = e.cost && typeof e.cost.base === 'number' ? String(e.cost.base) : e.points;
      const profiles = e.type === 'unit' ? arr(e.profiles).map((p) => ({ ...clean({ names: arr(p.names), stats: toStats(p.stats), unitType: p.unitType, subTypes: arr(p.subTypes), wargear: arr(p.wargear) }), rules: arr(p.rules) })) : undefined;
      const wprof = e.type === 'weapon' ? arr(e.profiles) : [];
      return clean({
        name: e.name, type: e.type, faction: e.faction, page: e.page, aliases: arr(e.aliases), role: e.role, unitType: e.unitType, subTypes: arr(e.subTypes), composition: e.composition, points,
        stats: e.type === 'weapon' && wprof.length === 1 ? wprof[0].stats : undefined,
        profiles: e.type === 'unit' ? profiles : (wprof.length > 1 ? wprof.map((p) => ({ ...clean({ names: [p.mode ? `${e.name} - ${p.mode}` : e.name], stats: p.stats }), rules: arr(p.rules) })) : undefined),
        rules: e.type === 'weapon' ? union(e.rules, wprof.length === 1 ? wprof[0].rules : []) : arr(e.rules), wargear: arr(e.wargear),
        options: arr(e.options).map((o) => o.text || [o.replaces?.length ? `Replace ${o.replaces.join(', ')}` : 'Take', 'with', arr(o.choices).map((c) => c.list ? `one from ${c.list}` : `${c.name}${c.points ? ` (+${c.points})` : ''}`).join(' or ')].join(' ')),
        summary: e.summary,
        // list-builder detail Codecii keeps but doesn't show
        cost: e.cost, choices: e.type === 'unit' && arr(e.options).length ? e.options : undefined, uncertain: arr(e.uncertain),
      });
    }).map((e) => ({ rules: [], ...e })),
    lists: m.lists,
  };
}

const picsFor = (pics, name) => { for (const [k, v] of pics?.attach ?? []) if (key(k) === key(name)) return v; return undefined; };
// rules for pictures that have no rule of their own yet: the role table, and maps printed without a named rule
function extraRules(m, pics) {
  if (!pics?.attach) return [];
  const have = new Set(m.rules.map((r) => key(r.name))), out = [];
  for (const name of pics.attach.keys()) {
    if (have.has(key(name))) continue;
    const mp = arr(m.maps).find((x) => key(x.name) === key(name));
    if (mp) out.push({ name, category: 'Deployment Map', page: mp.page, summary: `Deployment map for ${name}${mp.width && mp.depth ? `, on a ${mp.width}" by ${mp.depth}" board` : ''}.` });
    else if (m.roleKey) out.push({ name, category: 'Special Rule', page: m.roleKey.page, summary: [m.roleKey.text, arr(m.roleKey.roles).filter((r) => r.standard && r.standard !== r.name).map((r) => `${r.name} counts as ${r.standard}.`).join(' ')].filter(Boolean).join(' ') });
  }
  return out;
}

// "1-5, 8, 10-12" → [1,2,3,4,5,8,10,11,12]
export function pageList(spec, total) {
  if (!String(spec).trim() || /^all$/i.test(String(spec).trim())) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set();
  for (const part of String(spec).split(',')) {
    const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= total) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

// ---------- automatic rework: the checks that used to be done by hand afterwards ----------
// 1. Coverage: every unit, rule and detachment the book sheet names has an entry; if not, its page is read again.
// 2. Wargear links: what a unit carries must name an entry (weapon, wargear, rule or list) so Codecii can link it.
//    Printed forms are reduced to the entry's name: counts ("Two big shootas"), mounts ("Hull (Front) Mounted skorcha"),
//    profile prefixes ("Arms Profile: …"), modes ("Burna (Melee)") and plurals. "(Mek only)" moves the item onto that
//    model's own line. Whatever still has no entry is looked up on its pages by Claude (findPrompt).
export function coverage(m, sheet) {
  const have = new Set([...m.entities.map((e) => key(e.name)), ...m.rules.map((r) => key(r.name))]);
  const miss = (xs, kind) => arr(xs).map((x) => x?.name ?? x).filter((n) => n && !have.has(key(n))).map((n) => ({ name: n, kind }));
  return [...miss(sheet?.units, 'unit'), ...miss(sheet?.detachments, 'detachment'), ...miss(sheet?.rules, 'rule')];
}
// The PDF pages where a name is printed as a heading (capitals) or, failing that, at all; the contents page is skipped.
export function pagesFor(name, texts) {
  const up = String(name).toUpperCase(), low = String(name).toLowerCase();
  const usable = texts.filter((p) => !/^\s*CONTENTS\b/m.test(p.text));
  const heads = usable.filter((p) => p.text.includes(up)).map((p) => p.n);
  return heads.length ? heads.slice(0, 2) : usable.filter((p) => p.text.toLowerCase().includes(low)).map((p) => p.n).slice(0, 2);
}

const COUNT = /^(?:a|an|one|two|three|four|five|six|\d+)\s+/i;
const MOUNT = /^(?:(?:hull|sponson|turret|pintle|centreline|co-axial|front|rear|boresight|arm|carapace|side)(?:\s*\([^)]*\))?\s+)+mounted\s+/i;
export function gearParts(ref) {
  let s = String(ref ?? '').trim(), only = null, mode = null;
  s = s.replace(/^the\s+[\w-]+\s+profile\s+has\s+/i, '').replace(/^[\w -]+\sprofile:\s*/i, '');
  const o = /\s*\(([^()]*?)\s+only\)\s*$/i.exec(s); if (o) { only = o[1]; s = s.slice(0, o.index); }
  const md = /\s*\((melee|ranged|shooting|close combat|[^()]*\bmode)\)\s*$/i.exec(s); if (md) { mode = md[1]; s = s.slice(0, md.index); }
  const c = COUNT.exec(s); if (c) s = s.slice(c[0].length);
  s = s.replace(MOUNT, '').replace(/^(?:a|an|one|two|three|four)\s+/i, '').trim();
  return { name: s, only, mode };
}
const variants = (k) => [...new Set([k, k.replace(/^twin linked /, 'twin '), k.replace(/s$/, ''), k.replace(/es$/, ''), `${k}s`, k.replace(/z$/, ''), k.replace(/-/g, ' '), k.replace(/ /g, '-')])];
export function reworkWargear(m, known = []) {
  const idx = new Map();
  const names = [...m.entities.filter((e) => e.type !== 'unit').map((e) => e.name), ...m.rules.map((r) => r.name), ...m.lists.map((l) => l.name), ...arr(known)];
  for (const n of names) if (!idx.has(key(n))) idx.set(key(n), n);            // exact names first
  for (const n of names) for (const v of variants(key(n))) if (!idx.has(v)) idx.set(v, n);
  const find = (n) => { for (const v of variants(key(n))) if (idx.has(v)) return idx.get(v); return null; };
  const fixes = new Map(), unknown = new Map();
  const note = (from, to, unit) => { const k = `"${from}" → ${to}`; fixes.set(k, new Set([...(fixes.get(k) ?? []), unit])); };
  const fixRef = (ref, unit) => {
    if (idx.get(key(ref)) === ref) return { name: ref };
    const p = gearParts(ref), hit = find(p.name) ?? find(ref) ?? find(p.name.replace(/\s+with\s+.*$/i, ''));
    if (!hit) { unknown.set(p.name || ref, [...(unknown.get(p.name || ref) ?? []), unit]); return { name: p.name || ref, only: p.only }; }
    if (hit !== ref) note(ref, `${hit}${p.only ? `, on the ${p.only} only` : ''}`, unit);
    return { name: hit, only: p.only };
  };
  const entities = m.entities.map((e) => {
    if (e.type !== 'unit') return e;
    const notItem = (w) => /\b(see options|chosen from options|from the options)\b/i.test(w); // "two Arm Mounted Weapons (see Options)" is not an item
    const profiles = arr(e.profiles).map((pr) => ({ ...pr, wargear: arr(pr.wargear).filter((w) => !notItem(w)).map((w) => fixRef(w, e.name).name) }));
    const wargear = [];
    for (const w of arr(e.wargear).filter((x) => !notItem(x))) {
      const f = fixRef(w, e.name);
      if (!wargear.includes(f.name)) wargear.push(f.name);
      if (f.only) { // carried by one model only: put it on that model's line
        const pr = profiles.find((x) => arr(x.names).some((n) => key(n) === key(f.only) || key(n).includes(key(f.only))));
        if (pr && !arr(pr.wargear).includes(f.name)) pr.wargear = [...arr(pr.wargear), f.name];
      }
    }
    for (const pr of profiles) pr.wargear = [...new Set(pr.wargear)];
    // options name the same items (what they swap away, what they offer): kept in step so the Quartermaster file matches
    const options = arr(e.options).map((o) => ({ ...o, replaces: arr(o.replaces).filter((w) => !notItem(w)).map((w) => fixRef(w, e.name).name),
      choices: arr(o.choices).map((c) => (c.list || !c.name ? c : { ...c, name: fixRef(c.name, e.name).name })) }));
    return { ...e, wargear, profiles, options };
  });
  return { m: { ...m, entities }, fixes: [...fixes].map(([k, us]) => `${k} (${us.size === 1 ? [...us][0] : `${us.size} units`})`), unknown };
}

// One weapon read as several entries, one per mode ("Burna (Ranged)", "Burna (Melee)"): one entry with a profile per mode.
const MODE = /^(.*\S)\s*\((melee|ranged|shooting|close combat|[^()]*\bmode|[^()]*\bshot|[^()]*\bblast)\)\s*$/i;
export function mergeModes(m) {
  const groups = new Map(), merged = [];
  for (const e of m.entities) {
    const mm = e.type === 'weapon' && MODE.exec(e.name);
    if (mm) groups.set(key(mm[1]), [...(groups.get(key(mm[1])) ?? []), { e, base: mm[1], mode: mm[2] }]);
  }
  // "Plasma Pistol - Sustained" and "Plasma Pistol - Maximal" read as two entries: modes of one weapon when two or more share the name
  const dash = new Map();
  for (const e of m.entities) { const d = e.type === 'weapon' && /^(.*\S)\s+-\s+(\S.*)$/.exec(e.name); if (d) dash.set(key(d[1]), [...(dash.get(key(d[1])) ?? []), { e, base: d[1], mode: d[2] }]); }
  for (const [k, g] of dash) if (g.length > 1 && !groups.has(k)) groups.set(k, g);
  const drop = new Set(), add = [], rename = new Map(), partial = [];
  for (const [k, g] of groups) {
    const plain = m.entities.find((e) => e.type === 'weapon' && norm(e.name) === norm(g[0].base) && !g.some((x) => x.e === e));
    if (g.length < 2 && !plain) { partial.push(`${g[0].base} (only its ${g[0].mode} profile was found)`); }
    const base = plain?.name ?? g[0].base;
    const profiles = [...arr(plain?.profiles), ...g.flatMap(({ e, mode }) => arr(e.profiles).map((p) => ({ ...p, mode: p.mode ?? mode })))];
    const w = { ...(plain ?? g[0].e), name: base, profiles, rules: union(plain?.rules, g.flatMap(({ e }) => arr(e.rules))), lists: [...arr(plain?.lists), ...g.flatMap(({ e }) => arr(e.lists))].filter((x, i, a) => a.findIndex((y) => key(y.list) === key(x.list)) === i) };
    g.forEach(({ e }) => { drop.add(e); rename.set(key(e.name), base); }); if (plain) drop.add(plain);
    add.push(w); if (g.length > 1 || plain) merged.push(`${base}: ${g.map((x) => x.mode).join(', ')}`);
  }
  if (!add.length) return { m, merged, partial };
  const ren = (w) => rename.get(key(w)) ?? w;
  const entities = [...m.entities.filter((e) => !drop.has(e)), ...add].map((e) => (e.type !== 'unit' ? e
    : { ...e, wargear: [...new Set(arr(e.wargear).map(ren))], profiles: arr(e.profiles).map((p) => ({ ...p, wargear: [...new Set(arr(p.wargear).map(ren))] })),
      options: arr(e.options).map((o) => ({ ...o, replaces: arr(o.replaces).map(ren), choices: arr(o.choices).map((c) => (c.name ? { ...c, name: ren(c.name) } : c)) })) }));
  const lists = m.lists.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i, name: ren(i.name) })).filter((i, n, a) => a.findIndex((j) => key(j.name) === key(i.name)) === n) }));
  return { m: { ...m, entities, lists }, merged, partial };
}

export function findPrompt({ title, system, edition, sheet, names, pages }) {
  return `You are completing a draft of "${title}" (${system} ${edition}) read into Codecii, a private rules library.
Army: "${sheet.army}". Units in the draft carry these items, but the draft has no entry for them:
${names.map((n) => `- ${n}`).join('\n')}
Below are the pages that mention them (text may contain recognition errors).

Reply with ONLY one JSON object, no other words:
{"entities": [one per item this book defines: weapon {"name", "type": "weapon", "faction", "page", "profiles": [{"mode": mode name or null, "stats": {label: value as printed}, "rules": []}], "rules": [], "lists": [{"list", "points"}]}
   or wargear {"name", "type": "wargear", "faction", "page", "summary": what it does in your own words, "lists": [{"list", "points"}]}],
 "same": [{"ref": an item above, "entry": the name of an existing or new entry it really means, e.g. a plural or a mounted version}],
 "elsewhere": [items defined in the core rules or another book, not here]}
A weapon with modes or combi parts is ONE entry with one profile per mode. Never invent a name, number or profile; leave an item out if the pages don't settle it.

${pages.map((p) => `=== PDF page ${p.n} ===\n${String(p.text).slice(0, 6000)}`).join('\n')}`;
}
export function applyFound(m, found) {
  const have = new Set(m.entities.map((e) => `${key(e.name)}|${e.type}`));
  const added = [];
  const entities = [...m.entities];
  for (const e of arr(found?.entities)) {
    if (!e?.name || !['weapon', 'wargear'].includes(e.type)) continue;
    const was = entities.findIndex((x) => x.type === e.type && norm(x.name) === norm(e.name));
    if (was >= 0) { // a weapon found with only some of its modes: add the missing ones
      const old = entities[was], modes = new Set(arr(old.profiles).map((p) => norm(p.mode ?? '')));
      const more = arr(e.profiles).filter((p) => !modes.has(norm(p.mode ?? '')));
      if (more.length) { entities[was] = { ...old, profiles: [...arr(old.profiles), ...more] }; added.push(`${old.name} (${more.map((p) => p.mode ?? 'profile').join(', ')})`); }
      continue;
    }
    if (have.has(`${key(e.name)}|${e.type}`)) continue;
    entities.push({ ...e, faction: e.faction ?? m.entities.find((x) => x.faction)?.faction }); have.add(`${key(e.name)}|${e.type}`); added.push(e.name);
  }
  const same = new Map(arr(found?.same).filter((s) => s?.ref && s?.entry).map((s) => [key(s.ref), s.entry]));
  const ren = (w) => same.get(key(w)) ?? w;
  const out = entities.map((e) => (e.type !== 'unit' ? e : { ...e, wargear: [...new Set(arr(e.wargear).map(ren))], profiles: arr(e.profiles).map((p) => ({ ...p, wargear: [...new Set(arr(p.wargear).map(ren))] })),
    options: arr(e.options).map((o) => ({ ...o, replaces: arr(o.replaces).map(ren), choices: arr(o.choices).map((c) => (c.name ? { ...c, name: ren(c.name) } : c)) })) }));
  // list membership for the new entries
  const lists = m.lists.map((l) => ({ ...l, items: [...l.items] }));
  for (const e of arr(found?.entities)) for (const x of arr(e?.lists)) {
    if (!x?.list) continue;
    let l = lists.find((y) => key(y.name) === key(x.list)); if (!l) { l = { name: x.list, items: [] }; lists.push(l); }
    if (!l.items.some((i) => key(i.name) === key(e.name))) l.items.push({ name: e.name, points: x.points ?? null });
  }
  return { m: { ...m, entities: out, lists }, added, renamed: [...same].map(([a, b]) => `${a} → ${b}`), elsewhere: arr(found?.elsewhere) };
}

// A detachment that names the only units its slots take ("Retinue slots may only take Raptora Cadre") settles those units' roles.
export function rolesFromSlots(m) {
  const fixes = [];
  for (const r of m.rules) for (const sl of arr(r.detachment?.slots)) for (const n of arr(sl.only)) {
    const u = m.entities.find((e) => e.type === 'unit' && key(e.name) === key(n));
    if (!u || !sl.role || key(u.role ?? '') === key(sl.role)) continue;
    // a role its own badge shows clearly stands (some detachments let a slot take a unit of another role): flag it instead
    if (u.roleChecked) { fixes.push(`${u.name}: its badge shows ${u.role}, but ${r.name}'s ${sl.role} slots take only it. Left as ${u.role}: check the book.`); continue; }
    fixes.push(`${u.name}: ${u.role ? `read as ${u.role}, but` : 'no role read;'} ${r.name}'s ${sl.role} slots take only it, so ${sl.role}.`);
    u.role = sl.role;
  }
  return fixes;
}

// A core rulebook explains rules with sample units and weapons; this asks which of the draft's entries are only that.
export function examplePrompt({ title, entries, pages }) {
  return `You are checking a draft of "${title}", a core rulebook read into Codecii. Rulebooks explain rules with worked examples that use sample units and weapons; those are not entries players use.
Draft entries (name, type, page):
${entries.map((e) => `- ${e.name} (${e.type}, p.${e.page})`).join('\n')}

Reply with ONLY one JSON object, no other words:
{"examples": [names, exactly as above, of entries that appear only in worked examples, example boxes, diagrams or sample datasheets explaining a rule], "keep": [names that are real entries for players to use]}
Judge from the pages below. When unsure, keep the entry.

${pages.map((p) => `=== PDF page ${p.n} ===\n${String(p.text).slice(0, 4000)}`).join('\n')}`;
}
export function dropExamples(m, names) {
  const drop = new Set(arr(names).map(key));
  const gone = m.entities.filter((e) => drop.has(key(e.name))).map((e) => e.name);
  return { m: { ...m, entities: m.entities.filter((e) => !drop.has(key(e.name))), lists: m.lists.map((l) => ({ ...l, items: l.items.filter((i) => !drop.has(key(i.name))) })) }, gone };
}
