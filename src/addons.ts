// Optional books (fan-made or official add-ons) travel inside the one shared library file.
// Each device keeps its own choice of which add-ons it wants; Get latest library imports the core books
// plus only the chosen add-ons, and the Add-ons list can add or remove one at any time.
import type { ImportFile } from './importer';
import { sourceIdOf, type Picked } from './bundle';
import { pref } from './common';

const CHOSEN = 'addons.chosen';
const KNOWN = 'addons.known';

// What the device last saw in the library file, so the list shows without downloading again.
export interface AddonInfo { id: string; title: string; version?: string; type: 'fan' | 'official'; name?: string; published?: string; kb: number; summary?: string }

const read = <T,>(k: string, fallback: T): T => { try { return JSON.parse(pref.get(k) ?? '') as T; } catch { return fallback; } };

export const chosenAddons = (): Set<string> => new Set(read<string[]>(CHOSEN, []));
export function setAddonChosen(id: string, on: boolean) {
  const s = chosenAddons();
  if (on) s.add(id); else s.delete(id);
  pref.set(CHOSEN, JSON.stringify([...s]));
}
export const knownAddons = (): AddonInfo[] => read<AddonInfo[]>(KNOWN, []);

export const isAddon = (f: ImportFile | undefined) => !!f?.source?.addon;

export function addonInfo(f: ImportFile): AddonInfo {
  const a = f.source.addon!;
  const units = (f.entities ?? []).filter((e) => e.type === 'unit').length;
  return {
    id: sourceIdOf(f), title: f.source.title, version: f.source.version, type: a.type, name: a.name, published: f.source.published,
    kb: Math.round(JSON.stringify(f).length / 1024),
    summary: `${units} unit${units === 1 ? '' : 's'}, ${(f.rules ?? []).length} rules`,
  };
}

// Splits a downloaded library: core books always, add-ons only if this device chose them (or `only` names them).
// Remembers every add-on the file offered, for the Add-ons list.
export function pickFromLibrary(picked: Picked[], opts: { allowAddons: boolean; only?: string }): Picked[] {
  const offered = picked.filter((p) => p.fromLibrary && isAddon(p.file));
  if (offered.length || opts.allowAddons) pref.set(KNOWN, JSON.stringify(offered.map((p) => addonInfo(p.file))));
  if (opts.only) return picked.filter((p) => isAddon(p.file) && sourceIdOf(p.file) === opts.only);
  const chosen = chosenAddons();
  return picked.filter((p) => !p.fromLibrary || !isAddon(p.file) || (opts.allowAddons && chosen.has(sourceIdOf(p.file))));
}
