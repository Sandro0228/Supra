// PH1b: removes the photo wall's files the database has listed (migration 024). Kept apart from index.ts so the
// browser tests can run it with a stand-in client (tests/e2e/test_photo_purge.py).
//   db: a Supabase client made with the service role. Returns {sweep, removed} or throws.

export const BATCH = 100;

export async function purge(db, { budgetMs = 50000, now = () => Date.now() } = {}) {
  const sweep = await db.rpc('supra_photo_sweep');
  if (sweep.error) throw new Error('sweep: ' + sweep.error.message);
  const until = now() + budgetMs;
  let removed = 0;
  while (now() < until) {
    const take = await db.rpc('photo_purge_take', { 'p_limit': BATCH });
    if (take.error) throw new Error('take: ' + take.error.message);
    const names = take.data || [];
    if (!names.length) break;
    // Files already gone are no error: the Storage API skips names it doesn't have.
    const rm = await db.storage.from('photos').remove(names);
    if (rm.error) throw new Error('remove: ' + rm.error.message);
    const done = await db.rpc('photo_purge_done', { 'p_names': names });
    if (done.error) throw new Error('done: ' + done.error.message);
    removed += names.length;
  }
  return { sweep: sweep.data, removed };
}

// The secret must match, compared without stopping at the first difference.
export function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
