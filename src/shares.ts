// Short codes for lists and games. The full pack waits briefly on the server under a short code, so the QR is small and
// scans at once. If the server can't be reached the app falls back to the long offline code, so sharing never stops.
import { supabase } from './auth';

export const SHORT = 'CDC2.';
const SHAPE = /^CDC2\.[A-HJKMNP-Z2-9]{8}$/;
export const isShort = (t: string) => SHAPE.test(t.trim().toUpperCase().replace(/^CDC2\./i, SHORT));
export const isCode = (t: string) => t.startsWith('CDC1.') || isShort(t);

// A list is only needed for a few minutes; a game lasts the day. Both are removed early when the game ends.
export const LIST_MINUTES = 180;
export const GAME_MINUTES = 24 * 60;

const timeout = <T,>(p: PromiseLike<T>, ms = 8000) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

// The short code for a pack, or undefined if the server can't take it (offline, signed out, no access).
export async function putShare(long: string, minutes: number): Promise<string | undefined> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return undefined;
  try {
    const { data, error } = await timeout(supabase.rpc('codecii_share_put', { p_payload: long, p_ttl_minutes: minutes }));
    return !error && typeof data === 'string' && /^[A-Z0-9]{8}$/.test(data) ? SHORT + data : undefined;
  } catch { return undefined; }
}

// The long pack text behind a short code. Throws a plain message the player can act on.
export async function getShare(short: string): Promise<string> {
  const code = short.trim().toUpperCase().replace(/^CDC2\./, '');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('You need a connection to open a short code. Try again when you’re online.');
  let res;
  try { res = await timeout(supabase.rpc('codecii_share_get', { p_code: code })); }
  catch { throw new Error('Couldn’t reach the server. Check your connection and scan again.'); }
  if (res.error) throw new Error('Couldn’t open that code. Check you’re signed in and try again.');
  if (typeof res.data !== 'string' || !res.data) throw new Error('That code has expired or has been closed. Ask for a new one.');
  return res.data;
}

export async function dropShare(short?: string): Promise<void> {
  if (!short || !isShort(short)) return;
  try { await timeout(supabase.rpc('codecii_share_drop', { p_code: short.trim().toUpperCase().replace(/^CDC2\./, '') })); } catch { /* it expires on its own */ }
}
