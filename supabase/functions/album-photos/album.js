// PH4a: one page of the couple's shared album for a guest's link (migration 026). Kept apart from index.ts so the
// browser tests can run it with a stand-in client (tests/e2e/test_album_share.py).
//   db: a Supabase client made with the service role; body: {token, before?: {at, id}}.
// Answers {status: 'ok', photos: [{id, at, thumb, url}], more} with signed URLs that last an hour, or the status the
// database gave ('none', 'unavailable', 'rate_limited'), or {status: 'bad_request'}.

export const PAGE = 60,
  URL_LIFE = 3600;

const TOKEN = /^[A-Za-z0-9_-]{8,64}$/,
  UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function albumPage(db, body) {
  const token = body && body.token,
    before = body && body.before;
  if (typeof token !== 'string' || !TOKEN.test(token)) return { status: 'bad_request' };
  if (before != null && (typeof before !== 'object' || !UUID.test(String(before.id)) || isNaN(Date.parse(before.at))))
    return { status: 'bad_request' };
  const page = await db.rpc('album_page', {
    'p_token': token,
    'p_before_at': before ? before.at : null,
    'p_before_id': before ? before.id : null,
    'p_n': PAGE
  });
  if (page.error) throw new Error('album_page: ' + page.error.message);
  const out = page.data || {};
  if (out.status !== 'ok') return { status: out.status || 'unavailable' };
  const photos = out.photos || [];
  if (!photos.length) return { status: 'ok', photos: [], more: false };
  const names = photos.flatMap(p => [p.thumb, p.path]);
  const signed = await db.storage.from('photos').createSignedUrls(names, URL_LIFE);
  if (signed.error) throw new Error('sign: ' + signed.error.message);
  const url = new Map((signed.data || []).map(x => [x.path, x.signedUrl]));
  return {
    status: 'ok',
    // a photo whose file is missing is left out rather than shown broken
    photos: photos
      .filter(p => url.get(p.thumb) && url.get(p.path))
      .map(p => ({ id: p.id, at: p.at, thumb: url.get(p.thumb), url: url.get(p.path) })),
    // where the next page starts, even if a photo of this one was left out
    next: out.more ? { at: photos[photos.length - 1].at, id: photos[photos.length - 1].id } : null,
    more: !!out.more
  };
}
