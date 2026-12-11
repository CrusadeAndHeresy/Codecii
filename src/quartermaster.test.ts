import { describe, expect, it } from 'vitest';
import { isQmList, parsePlist, preferLegionNames, readQmList } from './quartermaster';

// A cut-down list in Quartermaster's own layout: one detachment, a character with a list pick and a choice inside an item,
// a squad with a sergeant and gear every model carries, a Legion-specific unit and a mount.
const k = (name: string, v: string) => `<key>${name}</key>${v}`;
const s = (x: string) => `<string>${x}</string>`;
const n = (x: number) => (Number.isInteger(x) ? `<integer>${x}</integer>` : `<real>${x}</real>`);
const dict = (...xs: string[]) => `<dict>${xs.join('')}</dict>`;
const arr = (...xs: string[]) => `<array>${xs.join('')}</array>`;
const item = (name: string, pts: number, count?: number, extra = '') => dict(k('Name', s(name)), k('Points', n(pts)), count !== undefined ? k('Count', n(count)) : '', extra);
const plist = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0">${body}</plist>`;

const traits = dict(k('Name', s('Traits')), k('Magic', arr(arr(item('Loyalist', 0, 1), item('Traitor', 0, 0)), arr(item('Dark Angels', 0, 0), item('Space Wolves', 0, 1)))));
const listPick = dict(k('Name', s('Legion Pistols')), k('Points', n(0)), k('Count', n(0)), k('Magic Items', arr(dict(k('Name', s('Legion Pistols')), k('Items', arr())))));
const speaker = dict(
  k('Name', s('Speaker of the Dead')), k('Points', n(100)), k('Size', n(1)),
  k('Equipment', arr(
    arr(item('bolt pistol', 0, 1), listPick),
    arr(item('Crozius Arcanum', 0, 1, k('Options', arr(arr(item('sword', 0, 0), item('axe', 0, 1)))))),
    arr(item('melta bombs', 5, 1)),
  )),
  k('Magic Items', arr(dict(k('Name', s('Prime Advantage')), k('Items', arr(dict(k('Name', s('Prime Advantage: Paragon of Battle')), k('Points', n(0)))))))),
);
const every = (name: string, pts: number) => dict(k('Name', s(name)), k('Points', n(pts)), k('Equipped', '<true/>'));
const slayers = dict(
  k('Name', s('Grey Slayer Pack')), k('Points', n(12)), k('Size', n(9)),
  k('Command', arr(arr(item('Huscarl', 37, 1, k('Options', arr(arr(item('frost blade', 0, 1)))))))),
  k('Equipment', arr(arr(every('bolt pistols', 0)), arr(item('Fenrisian axe', 0, 9), item('power fist', 10, 2)), arr(every('rad grenades', 1)))),
);
const mixed = dict(k('Name', s('mixed weapons')), k('Points', n(0)), k('Count', n(10)), k('Options', arr(arr(item('chainsword', 0, 1), item('chainaxe', 0, 1)))));
const inductii = dict(
  k('Name', s('Inductii Squad')), k('Points', n(0)), k('Size', n(0)),
  k('Attached Units', arr(dict(
    k('Name', s('Space Wolves Inductii Squad')), k('Points', n(9)), k('Size', n(10)),
    k('Command', arr(arr(item('Space Wolves Inductii Squad', 10, 1)))),
    k('Equipment', arr(arr(mixed))),
  ))),
);
const praetor = dict(
  k('Name', s('Praetor')), k('Points', n(120)), k('Size', n(1)),
  k('Mount', arr(arr(item('with Jump Pack', 20, 1)))),
  k('Equipment', arr(arr(item('Hull (Front) Mounted twin lascannon', 0, 1)), arr(item('bolter & bolt pistol', 0, 1)))),
);
const role = (cls: string, ...units: string[]) => dict(k('Class', s(cls)), k('Units', arr(...units)));
const detachment = dict(k('Army Name', s('Linebreaker Primary Detachment')), k('Organisation', arr(role('Command', speaker), role('Troops', slayers, inductii), role('High Command', praetor))));
const LIST = plist(dict(
  k('Army List Name', s('Loyalist Legiones Astartes')), k('Army Name', s('Test &amp; Trial')), k('System', s('HH3')), k('Notes', s('A note')),
  k('Organisation', arr(dict(k('Class', s('Detachments')), k('Units', arr(traits)), k('Detachments', arr(detachment))))),
));

describe('Quartermaster lists', () => {
  it('reads a property list', () => {
    expect(parsePlist(plist(dict(k('a', n(1.5)), k('b', arr(s('x'), '<true/>')), k('c', dict()))))).toEqual({ a: 1.5, b: ['x', true], c: {} });
    expect(isQmList(LIST)).toBe(true);
    expect(isQmList('<plist><dict><key>Other</key></dict></plist>')).toBe(false);
  });

  it('reads units, models, wargear and points exactly', () => {
    const r = readQmList(LIST);
    expect(r.name).toBe('Test & Trial');
    expect(r.source).toBe('quartermaster');
    expect(r.check?.notes).toEqual(['Loyalist, Space Wolves', 'A note']);
    const [speaker, slayers, inductii, praetor] = r.units;
    expect(speaker).toMatchObject({ slot: 'Command', name: 'Speaker of the Dead', models: 1, pts: 105, legion: 'Space Wolves' });
    // a choice inside an item is written as list apps print it; an option that only opens a list is left out when nothing was picked
    expect(speaker.details).toEqual(['bolt pistol', 'Crozius Arcanum (axe)', 'melta bombs', 'Prime Advantage: Paragon of Battle']);
    // gear every model carries costs once per model: 9 × 12 + 37 (Huscarl) + 2 × 10 (power fists) + 9 × 1 (rad grenades)
    expect(slayers).toMatchObject({ name: 'Grey Slayer Pack', models: 10, pts: 174 });
    expect(slayers.details).toEqual(['bolt pistols', '9× Fenrisian axe', '2× power fist', 'rad grenades', 'Huscarl: frost blade']);
    // a Legion's own version is the one in the list; the unit's own upgrade is not counted as a model
    expect(inductii).toMatchObject({ name: 'Space Wolves Inductii Squad', models: 10, pts: 100, details: ['mixed weapons (chainsword, chainaxe)'] });
    // a mount names the entry; mount positions and "&" are tidied for matching
    expect(praetor).toMatchObject({ name: 'Praetor with Jump Pack', pts: 140, details: ['twin lascannon', 'bolter, bolt pistol'] });
    expect(r.check?.sum).toBe(105 + 174 + 100 + 140);
  });

  it('prefers the Legion’s own entry when the library has one', () => {
    const r = preferLegionNames(readQmList(LIST), ['Space Wolves Speaker of the Dead', 'Grey Slayer Pack']);
    expect(r.units.map((u) => u.name)).toEqual(['Space Wolves Speaker of the Dead', 'Grey Slayer Pack', 'Space Wolves Inductii Squad', 'Praetor with Jump Pack']);
  });
});
