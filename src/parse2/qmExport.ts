// @ts-nocheck
// Same code as the Add a book test model (claude.ai artifact), kept in step with it.
// Quartermaster export: a full copy of the base army template with the book's own units, lists and detachments added,
// written as a .qmtemplate (Apple property list). Base template by Chris Curtis, used with permission and credited.

const arr = (v) => (Array.isArray(v) ? v : []);
const key = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const real = (n) => ({ __real__: n });

// ---------- property list writer ----------
export function toPlist(root) {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">', '<plist version="1.0">'];
  const w = (v, ind) => {
    const pad = '\t'.repeat(ind);
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) {
      if (!v.length) { out.push(`${pad}<array/>`); return; }
      out.push(`${pad}<array>`); for (const x of v) w(x, ind + 1); out.push(`${pad}</array>`); return;
    }
    if (typeof v === 'object') {
      if ('__real__' in v) { out.push(`${pad}<real>${v.__real__}</real>`); return; }
      if ('__data__' in v) { out.push(`${pad}<data>${v.__data__}</data>`); return; }
      const ks = Object.keys(v).filter((k) => v[k] !== undefined && v[k] !== null);
      if (!ks.length) { out.push(`${pad}<dict/>`); return; }
      out.push(`${pad}<dict>`); for (const k of ks) { out.push(`${pad}\t<key>${esc(k)}</key>`); w(v[k], ind + 1); } out.push(`${pad}</dict>`); return;
    }
    if (typeof v === 'boolean') { out.push(`${pad}<${v}/>`); return; }
    if (typeof v === 'number') { out.push(Number.isInteger(v) ? `${pad}<integer>${v}</integer>` : `${pad}<real>${v}</real>`); return; }
    out.push(`${pad}<string>${esc(v)}</string>`);
  };
  w(root, 0); out.push('</plist>');
  return out.join('\n');
}

// ---------- one parsed unit → a Quartermaster unit ----------
const STAT_ORDER = ['M', 'WS', 'BS', 'S', 'T', 'W', 'I', 'A', 'LD', 'CL', 'WP', 'IN', 'SAV', 'INV', 'AF', 'AS', 'AR', 'HP', 'TC'];
const LABEL = { SV: 'SAV', SAVE: 'SAV', INVULNERABLE: 'INV', LD: 'LD', LEADERSHIP: 'LD', MV: 'M', MOVE: 'M' };
function statString(stats) {
  const s = {};
  for (const [k, v] of Object.entries(stats ?? {})) s[LABEL[k.toUpperCase()] ?? k.toUpperCase()] = String(v).replace(/\s/g, '') || '-';
  const keys = [...STAT_ORDER.filter((k) => k in s), ...Object.keys(s).filter((k) => !STAT_ORDER.includes(k))];
  return keys.map((k) => `${k}${s[k]}`).join('•');
}
function rulesString(u, traits, body) {
  const p0 = body ?? arr(u.profiles)[0] ?? {};
  const type = u.unitType || p0.unitType || 'Infantry';
  const subs = (arr(u.subTypes).length ? u.subTypes : arr(p0.subTypes)).join(', ');
  return [traits, arr(u.rules).join(', '), `${type}${subs ? ` (${subs})` : ''}`].filter((x) => x !== undefined).join('; ');
}
export function qmUnit(u, ctx) {
  const profiles = arr(u.profiles);
  const models = Math.max(1, u.cost?.models ?? 1);
  const extra = arr(u.cost?.extra)[0];
  // the first profile is usually the leader on its own line; a squad's body is the profile the extra models buy
  const body = (extra && profiles.find((p) => arr(p.names).some((n) => key(n) === key(extra.model)))) ?? profiles[profiles.length - 1];
  const leaders = profiles.filter((p) => p !== body);
  const squad = models > 1 || !!extra;
  const baseCost = Number(u.cost?.base) || 0;
  // leaders take one model each of the starting count; the rest are the body. A fixed-size squad with no price per extra
  // model shares its cost evenly, so neither the body nor the leaders come out at 0 points.
  const leaderCount = squad ? Math.min(leaders.length, Math.max(0, models - 1)) : 0;
  const bodyCount = squad ? Math.max(1, models - leaderCount) : 1;
  const perModel = extra?.points != null ? Number(extra.points) : (squad ? baseCost / models : baseCost);
  const leaderPts = squad && leaderCount ? Math.max(0, (baseCost - perModel * bodyCount) / leaderCount) : 0;
  const unit = {
    Name: u.name,
    'Plural Name': squad && body?.names?.[0] ? `${body.names[0]}s` : undefined,
    Points: real(squad ? perModel : (u.cost?.base ?? 0)),
    Size: squad ? bodyCount : 1, 'Minimum Size': squad ? bodyCount : 1, 'Maximum Size': squad ? bodyCount + (extra?.max ?? 0) : 1,
    Stats: statString(body?.stats ?? profiles[0]?.stats),
    'Special Rules': rulesString(u, ctx.traits, body),
  };
  // every leader the unit comes with is in it: one group each, not one either/or group
  if (squad && leaderCount) unit.Command = leaders.slice(0, leaderCount).map((p) => [{ Additional: true, Count: 1, Default: true, Maximum: real(1), Name: arr(p.names)[0] ?? 'Leader', Points: real(leaderPts), 'Special Rules': `${p.unitType || u.unitType || 'Infantry'}${arr(p.subTypes).length ? ` (${p.subTypes.join(', ')})` : ''}`, Stats: statString(p.stats) }]);
  // what the unit comes with: one group per item, already equipped
  // (an item an option swaps away is shown once, in that option's group)
  const swapped = new Set(arr(u.options).flatMap((o) => arr(o.replaces)).map(key));
  const equipment = arr(u.wargear).filter((w) => !swapped.has(key(w))).map((w) => [{ Default: true, Equipped: true, Name: w, Points: real(0) }]);
  const magic = [];
  for (const o of arr(u.options)) {
    const group = [];
    for (const r of arr(o.replaces)) group.push({ Default: true, Equipped: true, Name: r, Points: real(0) });
    for (const c of arr(o.choices)) {
      if (c.list) { magic.push({ Items: [], Limit: real(limitNumber(o.limit) ?? 1), Name: c.list }); continue; }
      group.push({ Name: c.name, Points: real(Number(c.points) || 0), ...(limitNumber(o.limit) ? { Maximum: real(limitNumber(o.limit)) } : {}) });
    }
    if (group.length) equipment.push(group);
  }
  if (equipment.length) unit.Equipment = equipment;
  if (magic.length) unit['Magic Items'] = magic;
  return unit;
}
const limitNumber = (l) => { const m = /up to (\d+)/i.exec(String(l ?? '')); return m ? +m[1] : /^one$/i.test(String(l)) ? 1 : undefined; };

// ---------- the whole template ----------
export function buildTemplate({ base, borrowed, merged, sheet, title, credit }) {
  const t = JSON.parse(JSON.stringify(base));
  const report = { added: [], borrowed: [], lists: [], detachments: [], amendments: [], skipped: [] };
  t['Army List Name'] = `${base['Army List Name']} – ${title}`;
  const d = new Date();
  t.Version = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const classes = new Map(t.Organisation.map((o) => [o.Class, o]));
  // a book's role names ("War-engines", "Lords of War") matched to the template's sections ("War-engine", "Lord of War")
  const roleWord = (s) => key(s).replace(/\blords\b/, 'lord').replace(/s$/, '');
  const classFor = (role) => (role ? t.Organisation.find((o) => roleWord(o.Class) === roleWord(role)) : undefined);
  const have = new Set(t.Organisation.flatMap((o) => arr(o.Units).map((u) => key(u.Name))));
  // the base army's own faction words go first in every unit's rules ("Loyalist, Anathema Psykana, Talons of the Emperor"):
  // the words every unit of the base army shares, so one unit's own extras don't spread to the new units
  const traitSets = t.Organisation.filter((o) => !/detachment/i.test(o.Class)).flatMap((o) => arr(o.Units))
    .map((u) => String(u['Special Rules'] ?? '').split(';')[0].split(',').map((x) => x.trim()).filter(Boolean)).filter((xs) => xs.length);
  const traits = traitSets.length ? traitSets[0].filter((tr) => traitSets.every((xs) => xs.includes(tr))).join(', ') : '';
  const ctx = { army: base['Army List Name'], traits };

  for (const u of merged.entities.filter((e) => e.type === 'unit')) {
    if (have.has(key(u.name))) { report.skipped.push(`${u.name} (already in ${base['Army List Name']}; changes listed below)`); continue; }
    const cls = classFor(u.role);
    if (!cls) { report.skipped.push(`${u.name} (${u.role ? `no "${u.role}" section in ${base['Army List Name']}` : "no role, so it can't be placed: set its role and export again"})`); continue; }
    const role = cls.Class;
    cls.Units = [...arr(cls.Units), qmUnit(u, ctx)];
    have.add(key(u.name));
    report.added.push(`${u.name} (${role})`);
  }
  // units from other armies the book uses
  for (const [name, b] of Object.entries(borrowed ?? {})) {
    const named = [...arr(sheet?.otherUnits), ...merged.amendments.map((a) => a.text), ...merged.entities.flatMap((e) => [...arr(e.wargear), ...arr(e.options).map((o) => o.text)])].some((x) => key(x).includes(key(name)) || key(x).includes(key(b.unit.Name)));
    if (!named || have.has(key(b.unit.Name))) continue;
    // tidy a borrowed unit for this army: its faction words, and no other army's Legion-only options
    const unit = JSON.parse(JSON.stringify(b.unit));
    unit['Special Rules'] = String(unit['Special Rules'] ?? '').replace(/^[^;]*/, traits);
    const keep = (it) => !(it && typeof it === 'object' && it.Prerequisite && arr(it.Prerequisite).some((p) => !/^Prime/.test(String(p))));
    if (unit.Command) unit.Command = unit.Command.map((g) => g.filter(keep)).filter((g) => g.length);
    if (unit.Equipment) unit.Equipment = unit.Equipment.map((g) => g.filter(keep)).filter((g) => g.length);
    if (!unit.Command?.length) delete unit.Command;
    const into = classFor(b.role);
    if (!into) { report.skipped.push(`${b.unit.Name} (no "${b.role}" section in ${base['Army List Name']})`); continue; }
    into.Units = [...arr(into.Units), unit];
    have.add(key(b.unit.Name));
    report.borrowed.push(`${b.unit.Name} (${b.role}, from ${b.from})`);
  }
  // weapon and wargear lists
  t.Items = arr(t.Items);
  for (const l of merged.lists) {
    if (!l.items.length) continue;
    t.Items.push({ Category: l.name, Items: l.items.map((it) => ({ Category: l.name, Multiple: true, Name: it.name, Points: real(Number(it.points) || 0) })) });
    report.lists.push(`${l.name} (${l.items.length} items${l.items.some((x) => x.points == null) ? ', some without a price' : ''})`);
  }
  // detachments the book adds
  for (const r of merged.rules.filter((x) => x.detachment && arr(x.detachment.slots).length)) {
    if (have.has(key(r.name))) continue;
    const cls = /apex/i.test(r.category) ? 'Apex Detachments' : /primary/i.test(r.category) ? 'Detachments' : 'Auxiliary Detachments';
    if (!classes.get(cls)) { report.skipped.push(`${r.name} (no "${cls}" section in ${base['Army List Name']})`); continue; }
    const roleOf = (n) => merged.entities.find((e) => e.type === 'unit' && key(e.name) === key(n))?.role;
    const link = [...new Set(arr(r.detachment.unlockedBy).map(roleOf).filter(Boolean))];
    classes.get(cls).Units = [...arr(classes.get(cls).Units), {
      Command: r.detachment.slots.filter((s) => s.role).map((s) => [{ Count: s.count ?? 1, Default: true, Maximum: real(s.count ?? 1), Name: s.role, Points: real(0) }]),
      'Detachment Definition': true, ...(link.length ? { 'Link Requirement': { Roles: link } } : {}), 'Maximum Size': 0, 'Minimum Size': 0, Name: r.name, 'Per Unit': true, Points: real(0), Size: 0,
    }];
    report.detachments.push(`${r.name}: ${r.detachment.slots.map((s) => `${s.count ?? 1} ${s.role}${arr(s.only).length ? ` (only ${s.only.join(', ')})` : ''}`).join(', ')}${arr(r.detachment.unlockedBy).length ? `; unlocked by ${r.detachment.unlockedBy.join(', ')}` : ''}`);
  }
  // changes to base units: listed for now, applied by hand in Quartermaster
  for (const a of merged.amendments) report.amendments.push(`${a.target.unit}: ${a.change} ${a.part} – ${a.text}`);
  return { xml: toPlist(t), template: t, report, credit, fileName: `${t['Army List Name'].replace(/[^A-Za-z0-9 \-]+/g, '').replace(/\s+/g, ' ').trim()}.qmtemplate` };
}
