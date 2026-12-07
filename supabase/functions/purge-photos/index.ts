// PH1b Edge Function: removes files of deleted photos, unfinished uploads and albums past their keeping date.
// Called daily by pg_cron through pg_net with the header x-purge-secret (set up as in supabase/024_photo_purge.sql).
// Deploy: supabase functions deploy purge-photos --no-verify-jwt ; supabase secrets set PURGE_SECRET=<random>
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { purge, sameSecret } from './purge.js';

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!sameSecret(req.headers.get('x-purge-secret'), Deno.env.get('PURGE_SECRET'))) {
    return new Response('forbidden', { status: 403 });
  }
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  try {
    const out = await purge(db);
    console.log('purge-photos', JSON.stringify(out));
    return Response.json(out);
  } catch (e) {
    console.error('purge-photos', String(e));
    return Response.json({ error: String(e) }, { status: 500 });
  }
});
