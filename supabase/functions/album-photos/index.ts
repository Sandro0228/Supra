// PH4a Edge Function: a page of the couple's shared album for a guest's link, with signed URLs (migration 026).
// Guests have no login, so the database checks their link (album_page) and this function signs the files.
// Deploy: supabase functions deploy album-photos --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { albumPage } from './album.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info'
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  try {
    const body = await req.json().catch(() => null);
    const out = await albumPage(db, body);
    return Response.json(out, { status: out.status === 'bad_request' ? 400 : 200, headers: CORS });
  } catch (e) {
    console.error('album-photos', String(e));
    return Response.json({ status: 'error' }, { status: 500, headers: CORS });
  }
});
