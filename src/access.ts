// Who may use the app, kept free of any Supabase import so it can be tested on its own.
// The list of people lives in the database (codecii_access), not in this public code.

export type Role = 'owner' | 'tester';
export type Access = 'allowed' | 'offline-allowed' | 'sign-in' | 'not-invited';

export interface AccessInput {
  signedIn: boolean;       // there is a stored session
  role?: Role | null;      // the list's answer for that session; null = not on the list, undefined = couldn't ask
  online: boolean;         // navigator.onLine
  seenBefore: boolean;     // this device has completed a sign-in before
  networkError: boolean;   // a check failed because the server couldn't be reached
}

// Invited accounts get in. When the server can't be asked, a device that has been let in before still opens,
// so the app works at the table. A clear "not on the list" always wins.
export function decideAccess(i: AccessInput): Access {
  if (i.signedIn && i.role) return 'allowed';
  if (i.signedIn && i.role === null) return 'not-invited';
  if (i.seenBefore && (!i.online || i.networkError)) return 'offline-allowed';
  return 'sign-in';
}

// A code as pasted from an email: digits only, whatever spaces came with it.
export const cleanCode = (s: string) => s.replace(/\D/g, '').slice(0, 10);
export const cleanEmail = (s: string) => s.trim().toLowerCase();
