// A unit or wargear page, built from the same pieces as an army-list card (unitCard.ts), so there is one way to show a unit.
import type { LibraryDB } from './db';
import type { Entity, Source, Stat } from './model';
import { gearFromEntity, ruleItem, typeItems, type ChoiceItem, type GearItem, type RuleCache, type RuleItem } from './unitCard';
import { getEntity, mergedLine } from './views';

export interface PageProfile {
  names: string[];           // empty when the entry has a single line
  stats: Stat[];
  types: RuleItem[];
  rules: RuleItem[];
  traits: RuleItem[];
  wargear: GearItem[];
}
// A swap as shown: profile links are indexes into profiles (-1 = not a profile line of this unit).
export interface SwapView { replaces: string; for: { name: string; profileIndex: number }[]; choices: ChoiceItem[] }
export interface EntityPage {
  entity: Entity;
  source?: Source;
  multi: boolean;            // several profile lines, each its own dropdown
  profiles: PageProfile[];   // always at least one
  swaps: SwapView[];
  options: ChoiceItem[];
  differs: { source?: Source; stats: Stat[]; profiles?: { names: string[]; stats: Stat[] }[]; page?: string }[]; // other books' readings that differ
  usedBy: Entity[];          // units that carry this weapon/wargear
  carriedFor: Record<string, string>; // carrier id → the profile line(s) that take this item
}

export async function loadEntityPage(db: LibraryDB, entityId: string): Promise<EntityPage | undefined> {
  const entity = await db.entities.get(entityId);
  if (!entity) return;
  const cache: RuleCache = new Map();
  const fac = entity.faction;
  const own = entity.profiles ?? [];
  const lineOf = async (names: string[], stats: Stat[], p?: (typeof own)[number]): Promise<PageProfile> => {
    const src = mergedLine(entity, p);
    const [types, rules, traits, wargear] = await Promise.all([
      typeItems(db, entity.editionId, src.unitType, src.subTypes, fac, cache),
      Promise.all(src.rules.map((r) => ruleItem(db, r, fac, cache))),
      Promise.all(src.traits.map(async (r) => ({ ...(await ruleItem(db, r, fac, cache)), trait: true }))),
      Promise.all(src.wargearIds.map((id) => gearFromEntity(db, id, fac, cache, new Set()))),
    ]);
    return { names, stats, types, rules, traits, wargear };
  };
  const profiles = own.length ? await Promise.all(own.map((p) => lineOf(p.names, p.stats, p))) : [await lineOf([], entity.stats)];

  const profileIndexOf = (name?: string) => (name ? own.findIndex((p) => p.names.includes(name)) : -1);
  const choice = async (c: { name: string; points?: string; wargearId?: string; profile?: string }): Promise<ChoiceItem> => {
    const w = c.wargearId ? await getEntity(db, c.wargearId, fac) : undefined;
    return { name: c.name, points: c.points, entityId: w?.id, profileIndex: profileIndexOf(c.profile) };
  };
  const swaps: SwapView[] = await Promise.all((entity.swaps ?? []).map(async (sw) => ({
    replaces: sw.replaces,
    for: sw.for.map((name) => ({ name, profileIndex: profileIndexOf(name) })),
    choices: await Promise.all(sw.choices.map(choice)),
  })));
  const options = await Promise.all((entity.options ?? []).map(choice));

  // A swap sits under the weapon it replaces, on the profile line(s) it applies to; the rest stay in "Options and swaps".
  for (const p of profiles) {
    for (const w of p.wargear) {
      const here = swaps.filter((s) => s.replaces === w.name && (s.for.length === 0 || s.for.some((f) => p.names.includes(f.name))));
      if (here.length) w.choices = here.flatMap((s) => s.choices);
    }
  }

  const plain = entity.id.split('~')[0];
  const usedBy = (await db.entities.where('wargearIds').anyOf([entity.id, plain]).toArray()).filter((u) => u.id !== entity.id);
  const carriedFor: Record<string, string> = {};
  for (const u of usedBy) {
    const lines = (u.profiles ?? []).filter((p) => p.wargearIds.some((w) => w === entity.id || w === plain)).map((p) => p.names.join(' / '));
    if (lines.length) carriedFor[u.id] = lines.join('; ');
  }
  const srcs = new Map((await db.sources.toArray()).map((x) => [x.id, x]));
  const differs = (entity.variants ?? []).map((v) => ({ source: srcs.get(v.sourceId), stats: v.stats, profiles: v.profiles?.map((p) => ({ names: p.names, stats: p.stats })), page: v.page }));
  return { entity, source: srcs.get(entity.sourceId), differs, multi: own.length > 0, profiles, swaps, options, usedBy, carriedFor };
}
