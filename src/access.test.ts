import { describe, expect, it } from 'vitest';
import { cleanCode, cleanEmail, decideAccess } from './access';

describe('decideAccess', () => {
  const base = { signedIn: false, online: true, seenBefore: false, networkError: false };
  it('lets an invited account in', () => {
    expect(decideAccess({ ...base, signedIn: true, role: 'owner' })).toBe('allowed');
    expect(decideAccess({ ...base, signedIn: true, role: 'tester' })).toBe('allowed');
  });
  it('refuses an account that is not on the list, even on a known device', () => {
    expect(decideAccess({ ...base, signedIn: true, role: null })).toBe('not-invited');
    expect(decideAccess({ ...base, signedIn: true, role: null, seenBefore: true, online: false })).toBe('not-invited');
  });
  it('shows sign-in when there is no session', () => {
    expect(decideAccess(base)).toBe('sign-in');
    expect(decideAccess({ ...base, seenBefore: true })).toBe('sign-in');
  });
  it('a first-time device cannot get in without the server', () => {
    expect(decideAccess({ ...base, online: false })).toBe('sign-in');
    expect(decideAccess({ ...base, signedIn: true, networkError: true })).toBe('sign-in');
  });
  it('a device that has been let in before opens offline', () => {
    expect(decideAccess({ ...base, seenBefore: true, online: false })).toBe('offline-allowed');
    expect(decideAccess({ ...base, signedIn: true, seenBefore: true, networkError: true })).toBe('offline-allowed');
  });
  it('tidies what is typed or pasted', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanEmail(' Someone@Example.com ')).toBe('someone@example.com');
  });
});
