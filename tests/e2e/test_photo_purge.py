"""PH1b: the purge Edge Function's logic (supabase/functions/purge-photos/purge.js) with a stand-in Supabase client."""
from harness import Ctx, test

FAKE = """async ({queue, fail, budget}) => {
  const m = await import('/supabase/functions/purge-photos/purge.js');
  const calls = [], removed = [];
  let t = 0;
  const db = {
    rpc: async (fn, args) => {
      calls.push(fn);
      if (fail === fn) return {error: {message: 'boom'}};
      if (fn === 'supra_photo_sweep') return {data: {deleted: 1, unfinished: 0, expired: 2}};
      if (fn === 'photo_purge_take') return {data: queue.slice(0, args.p_limit)};
      if (fn === 'photo_purge_done') { queue = queue.filter(n => !args.p_names.includes(n)); return {data: args.p_names.length}; }
    },
    storage: {from: b => ({remove: async names => {
      calls.push('remove:' + b);
      if (fail === 'remove') return {error: {message: 'storage down'}};
      removed.push(...names); return {data: names.map(name => ({name}))};
    }})}
  };
  let out, err = null;
  try { out = await m.purge(db, {budgetMs: budget || 50000, now: () => (t += 10)}); } catch (e) { err = String(e); }
  return {out, err, calls, removed, left: queue,
          secret: [m.sameSecret('abc', 'abc'), m.sameSecret('abc', 'abd'), m.sameSecret(null, ''), m.sameSecret('', ''),
                   m.sameSecret('abc', 'abcd')]};
}"""

def run(pw, base, **kw):
    c = Ctx(pw, base, session=False)
    p = c.goto('/privacy')
    r = p.evaluate(FAKE, {'queue': kw.get('queue', []), 'fail': kw.get('fail'), 'budget': kw.get('budget')})
    c.close()
    return r

@test
def purge_removes_every_listed_file_in_batches(pw, base):
    names = ['ev/%03d.jpg' % i for i in range(250)]
    r = run(pw, base, queue=names)
    assert r['err'] is None, r['err']
    assert r['out'] == {'sweep': {'deleted': 1, 'unfinished': 0, 'expired': 2}, 'removed': 250}, r['out']
    assert r['removed'] == names and r['left'] == []
    assert r['calls'][0] == 'supra_photo_sweep'
    assert r['calls'].count('remove:photos') == 3, 'batches of 100'
    assert r['secret'] == [True, False, False, False, False], r['secret']

@test
def purge_with_nothing_listed_only_sweeps(pw, base):
    r = run(pw, base)
    assert r['out']['removed'] == 0 and r['calls'] == ['supra_photo_sweep', 'photo_purge_take'], r['calls']

@test
def purge_keeps_names_listed_when_storage_fails(pw, base):
    r = run(pw, base, queue=['a.jpg', 'a-t.jpg'], fail='remove')
    assert 'storage down' in r['err'] and r['left'] == ['a.jpg', 'a-t.jpg'], r
    assert 'photo_purge_done' not in r['calls']
    r = run(pw, base, queue=['a.jpg'], fail='supra_photo_sweep')
    assert 'sweep' in r['err'] and r['calls'] == ['supra_photo_sweep'], r

@test
def purge_stops_when_its_time_is_up(pw, base):
    r = run(pw, base, queue=['ev/%03d.jpg' % i for i in range(1000)], budget=45)
    assert r['err'] is None and 0 < r['out']['removed'] < 1000 and len(r['left']) == 1000 - r['out']['removed'], r['out']
