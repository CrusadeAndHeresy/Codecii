// Codecii book parse: the owner's app sends a prompt (with page pictures, or text only for the whole-book steps) and gets Claude's reply back.
// Only the owner on codecii_access may call it. Needs the ANTHROPIC_API_KEY secret; CODECII_PARSE_MODEL is optional.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const MODEL = Deno.env.get('CODECII_PARSE_MODEL') || 'claude-sonnet-5-5';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { message: 'POST only.' });

  // who is asking: their own token, checked against the invite list
  const auth = req.headers.get('Authorization') ?? '';
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: role, error: roleErr } = await sb.rpc('codecii_my_role');
  if (roleErr || role !== 'owner') return reply(403, { message: 'Only the owner can parse books.' });

  let body: { check?: boolean; prompt?: string; image?: string; images?: string[] };
  try { body = await req.json(); } catch { return reply(400, { message: 'Send JSON.' }); }
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (body.check) return reply(200, key ? { ready: true, model: MODEL } : { ready: false, message: 'The Claude API key is not set on the server yet.' });
  if (!key) return reply(503, { message: 'The Claude API key is not set on the server yet.' });
  if (!body.prompt) return reply(400, { message: 'Needs a prompt.' });
  const images = [...(body.images ?? []), ...(body.image ? [body.image] : [])];
  if (images.length > 4 || images.some((i) => i.length > 7_000_000)) return reply(413, { message: 'Too many or too big page pictures.' });

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 16000,
      messages: [{ role: 'user', content: [
        ...images.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
        { type: 'text', text: body.prompt },
      ] }],
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) return reply(res.status === 429 ? 429 : 502, { message: `Claude API: ${out?.error?.message ?? res.statusText}` });
  const text = (out.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
  return reply(200, { text, model: out.model, usage: out.usage, stop: out.stop_reason });
});
