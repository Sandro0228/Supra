// E1b Edge Function: the bank's message about a payment (docs/PAYMENTS.md, migration 030). The bank has no Supra
// login, so this is deployed without JWT checks; Bank of Georgia's messages are signed, and whatever a message says,
// the bank is asked for the payment's state before a plan is granted.
// Deploy: supabase functions deploy bank-callback --no-verify-jwt
// Secrets: as checkout (PAY_BANK, BOG_CLIENT_ID, BOG_CLIENT_SECRET, BOG_PUBLIC_KEY).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { bankCallback, bankFromEnv } from '../_shared/pay.js';

const env = (k: string) => Deno.env.get(k) ?? '';
const bank = bankFromEnv(env);

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!bank) return Response.json({ status: 'off' }, { status: 503 });
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  try {
    const raw = await req.text();
    const [code, out] = await bankCallback(db, bank, raw, req.headers);
    if (code === 401) console.error('bank-callback: bad signature');
    return Response.json(out, { status: code });
  } catch (e) {
    // 500: the bank tries again later
    console.error('bank-callback', String(e));
    return Response.json({ status: 'error' }, { status: 500 });
  }
});
