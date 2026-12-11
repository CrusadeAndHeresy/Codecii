import { describe, expect, it } from 'vitest';
import { RELEASE, staleBooks } from './release';

const src = (title: string, revision?: string) => ({ id: title, title, revision } as any);
describe('what a device needs after a release', () => {
  it('flags only listed books with an older or missing revision', () => {
    const [t, r] = Object.entries(RELEASE.books)[0];
    const out = staleBooks([src(t), src(t.toUpperCase() + '!', r), src('Some Other Book')]);
    expect(out.map((s) => s.title)).toEqual([t]);
    expect(staleBooks([src(t, '2099-01-01')])).toEqual([]);
  });
  // A fourth number (0.9.7.5 onwards) marks an owner-only build: it shows no release notice, so RELEASE keeps the last release.
  it('the version matches package.json', async () => {
    const pkg = await import('../package.json');
    expect(RELEASE.version).toBe(pkg.version.split('.').slice(0, 3).join('.'));
  });
});
