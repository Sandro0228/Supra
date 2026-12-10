// E1b Edge Function: the couple's Pay button and their return from the bank (docs/PAYMENTS.md, migration 030).
// POST {event, kind, qty?, item?, lang?} → {status: 'ok', order, redirect} (go to the bank's page) or why not.
// POST {check: order} → {status: 'paid' | 'created' | 'failed' | 'expired' | 'refunded' | 'not_found'}.
// Who pays comes from the couple's session, never from the body.
// Deploy: supabase functions deploy checkout
// Secrets: PAY_BANK=bog, BOG_CLIENT_ID, BOG_CLIENT_SECRET, BOG_PUBLIC_KEY, SITE_URL (e.g. https://supra.ge).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { bankFromEnv, checkOrder, startCheckout } from '../_shared/pay.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info'
};
const env = (k: string) => Deno.env.get(k) ?? '';
const bank = bankFromEnv(env);

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });
  if (!bank || !env('SITE_URL')) return Response.json({ status: 'off' }, { headers: CORS });
  const url = env('SUPABASE_URL');
  const db = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
    const who = jwt ? await db.auth.getUser(jwt) : null;
    const user = who && !who.error ? who.data.user?.id : null;
    const body = await req.json().catch(() => null);
    const out =
      body && body.check
        ? await checkOrder(db, bank, user, { order: body.check })
        : await startCheckout(db, bank, user, body, {
            url: env('SITE_URL'),
            callback: url.replace(/\/$/, '') + '/functions/v1/bank-callback'
          });
    const code = out.status === 'signed_out' ? 401 : out.status === 'bad_request' ? 400 : 200;
    return Response.json(out, { status: code, headers: CORS });
  } catch (e) {
    console.error('checkout', String(e));
    return Response.json({ status: 'error' }, { status: 500, headers: CORS });
  }
});
