import { describe, expect, it } from 'vitest';
import { missionSections, placeRules } from './missionSections';
import { resolveRule } from './store';
import type { Printing, Rule, Source } from './model';

// Invented text only: the repository is public.
const kinds = (t: string) => missionSections(t).map((s) => s.kind);

describe('mission sections', () => {
  it('splits headings on their own line and keeps the order', () => {
    const t = 'A tale.\n\nThe Armies\n\nBring two.\n\nGame Length\n\nFour turns.\n\nVictory Conditions: Hold\n\nMost wins.\n\nMission Special Rules\n\nUse Fog.';
    expect(kinds(t)).toEqual(['overview', 'armies', 'length', 'victory', 'special']);
    expect(missionSections(t)[3].paras).toEqual(['Hold', 'Most wins.']);
  });
  it('splits "Heading: text" paragraphs and keeps both objective lists under victory', () => {
    const t = 'Intro.\n\nPrimary Objectives: Hold.\n\nSecondary Objectives: Run (2).\n\nObjective Markers:\n• One.\n\nMission Special Rules: Fog.';
    const s = missionSections(t);
    expect(s.map((x) => x.kind)).toEqual(['overview', 'victory', 'objectives', 'special']);
    expect(s[1].paras).toEqual(['Primary Objectives: Hold.', 'Secondary Objectives: Run (2).']);
    expect(s[2].paras).toEqual(['• One.']);
  });
  it('splits a mission printed as one paragraph', () => {
    expect(kinds('Set up as normal. Victory Conditions: Hold. Secondary: Run (2). Objectives: one marker. Mission Special Rules: Fog.'))
      .toEqual(['overview', 'victory', 'objectives', 'special']);
  });
  it('leaves a sentence that merely starts with a heading word alone', () => {
    expect(kinds('Sectors are marked on the map.\n\nObjectives matter here.')).toEqual(['overview']);
  });
  it('puts each rule where it is listed', () => {
    const s = missionSections('Fog rolls in.\n\nVictory Conditions: Hold Fast.\n\nMission Special Rules: Fog and Mud.');
    const r = (name: string, category = 'Mission Special Rule') => ({ id: name, name, category });
    const p = placeRules(s, [r('Fog Mission Special Rule'), r('Hold Fast (X)'), r('Unlisted')], [r('Mud'), r('Rolls')]);
    expect(p.rows.get('special')!.map((x) => x.id)).toEqual(['Fog Mission Special Rule', 'Unlisted', 'Mud']);
    expect(p.rows.get('victory')!.map((x) => x.id)).toEqual(['Hold Fast (X)']);
    expect(p.chips.get('overview')!.map((x) => x.id)).toEqual(['Rolls']);
  });
  it('does not open a passing core rule, or repeat one already listed', () => {
    const s = missionSections('Mission Special Rules: Fog applies after Deployment.');
    const r = (name: string, category: string) => ({ id: name, name, category });
    const p = placeRules(s, [r('Fog Mission Special Rule', 'Mission Special Rule')], [r('Fog', 'Mission Special Rule'), r('Deployment', 'Rule')]);
    expect(p.rows.get('special')!.map((x) => x.id)).toEqual(['Fog Mission Special Rule']);
    expect(p.chips.get('special')!.map((x) => x.id)).toEqual(['Deployment']);
    const both = placeRules(s, [], [r('Fog', 'Mission Special Rule'), r('Fog Mission Special Rule', 'Mission Special Rule')]);
    expect(both.rows.get('special')!.map((x) => x.id)).toEqual(['Fog Mission Special Rule']);
  });
});

describe('a shared mission special rule', () => {
  const source = (id: string, published: string, isCore = false) => ({ id, published, isCore }) as Source;
  const sources = new Map([source('core', '2025-01-01', true), source('pack', '2026-02-01'), source('later', '2026-03-01')].map((s) => [s.id, s]));
  const rule = { id: 'r', category: 'Mission Special Rule' } as Rule;
  const printing = (sourceId: string) => ({ id: `r|${sourceId}`, sourceId, fullText: `Fog from ${sourceId}.`, status: 'verified' }) as Printing;
  const from = (book: string | undefined, ids: string[]) => resolveRule(rule, ids.map(printing), [], sources, book).current!.source.id;
  it('cites the mission book, else the core rulebook, not just the newest', () => {
    expect(from('pack', ['core', 'pack', 'later'])).toBe('pack');
    expect(from('pack', ['core', 'later'])).toBe('core');
    expect(from(undefined, ['core', 'later'])).toBe('later');
  });
});
