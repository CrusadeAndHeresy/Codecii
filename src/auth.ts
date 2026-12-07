import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { cleanEmail, decideAccess, type Access, type Role } from './access';

// The publishable key is designed to be public. What protects the data is the sign-in and the row-level security
// policies; neither depends on this key staying secret.
const SUPABASE_URL = 'https://fjgsdltxevbvvewkkvbl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_7XsdwvpKhUN1uGzmUIE_wg_DBUputiz';

const SEEN_KEY = 'rl-let-in-v2';
const seen = {
  get: () => { try { return localStorage.getItem(SEEN_KEY); } catch { return null; } },
  set: (r: Role) => { try { localStorage.setItem(SEEN_KEY, r); } catch { /* storage unavailable */ } },
  clear: () => { try { localStorage.removeItem(SEEN_KEY); } catch { /* storage unavailable */ } },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export type { Access, Role };
export const myRole = () => seen.get() as Role | null;

const TIMEOUT = Symbol('timeout');
// A device that has been let in before only waits a moment for the server (bad venue Wi-Fi), then opens from what it knows.
const within = <T,>(p: PromiseLike<T>) =>
  Promise.race([p, new Promise<typeof TIMEOUT>((resolve) => setTimeout(() => resolve(TIMEOUT), seen.get() ? 1500 : 5000))]);

// What the app should do on load, or just after a code is accepted.
export async function checkAccess(): Promise<Access> {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const decide = (signedIn: boolean, role: Role | null | undefined, networkError: boolean) =>
    decideAccess({ signedIn, role, online, seenBefore: !!seen.get(), networkError });

  const session = await within(supabase.auth.getSession());
  if (session === TIMEOUT) return decide(false, undefined, true);
  if (!session.data.session) return decide(false, undefined, !!session.error && isAuthRetryableFetchError(session.error));

  const answer = await within(supabase.rpc('codecii_my_role'));
  if (answer === TIMEOUT || answer.error) return decide(true, undefined, true);
  const role = (answer.data ?? null) as Role | null;
  const access = decide(true, role, false);
  if (role) seen.set(role);
  if (access === 'not-invited') { seen.clear(); await supabase.auth.signOut(); }
  return access;
}

// Emails a code. An address that isn't invited gets the same answer, so the list can't be probed from here.
export async function sendCode(email: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await supabase.auth.signInWithOtp({
    email: cleanEmail(email), options: { shouldCreateUser: true, data: { via: 'codecii' } },
  });
  if (!error) return { ok: true };
  if (isAuthRetryableFetchError(error) && !error.status) return { ok: false, message: 'No connection. You need to be online to sign in.' };
  if (error.status === 429) return { ok: false, message: 'Too many tries. Wait a minute, then send again.' };
  if (/database error/i.test(error.message)) return { ok: true }; // refused by the invite list
  return { ok: false, message: 'The code couldn’t be sent. Try again shortly.' };
}

export async function verifyCode(email: string, token: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await supabase.auth.verifyOtp({ email: cleanEmail(email), token, type: 'email' });
  if (error) return { ok: false, message: isAuthRetryableFetchError(error) ? 'No connection. Try again.' : 'That code isn’t right or has expired.' };
  const access = await checkAccess();
  if (access === 'allowed') return { ok: true };
  return { ok: false, message: access === 'not-invited' ? 'This address isn’t on the invite list.' : 'Couldn’t check your invite. Try again.' };
}

export async function signOut(): Promise<void> {
  seen.clear();
  await supabase.auth.signOut();
}

// ---------- Invites (the database only lets the owner do these) ----------
export async function listInvites(): Promise<string[]> {
  const { data, error } = await supabase.from('codecii_access').select('email').eq('role', 'tester').order('email');
  if (error) throw new Error('Couldn’t load the invites. You need to be online.');
  return (data ?? []).map((r) => r.email as string);
}
export async function addInvite(email: string): Promise<void> {
  const { error } = await supabase.from('codecii_access').insert({ email: cleanEmail(email) });
  if (error) throw new Error(error.code === '23505' ? 'Already on the list.' : 'Couldn’t add that invite.');
}
export async function removeInvite(email: string): Promise<void> {
  const { error } = await supabase.from('codecii_access').delete().eq('email', email);
  if (error) throw new Error('Couldn’t remove that invite.');
}

// Fires when the session ends (sign-out here, or a revoked session).
export function onSignedOut(cb: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') { seen.clear(); cb(); } });
  return () => data.subscription.unsubscribe();
}
