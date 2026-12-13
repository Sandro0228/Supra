"""Runs every browser test file. Usage: python3 tests/e2e/run_all.py [name-filter]

SUPRA_SHARD=k/n runs only every n-th test, starting at the k-th (1-based), so CI can split one browser's tests over
n machines. Tests are dealt out in turn, which spreads the slow ones (big plans) over the shards."""
import sys, os, importlib
sys.path.insert(0, os.path.dirname(__file__))
import harness
from playwright.sync_api import sync_playwright

flt = sys.argv[1] if len(sys.argv) > 1 else ''
for mod in sorted(f[:-3] for f in os.listdir(os.path.dirname(__file__)) if f.startswith('test_') and f.endswith('.py')):
    importlib.import_module(mod)
harness.RESULTS[:] = [f for f in harness.RESULTS if flt in f.__name__ or flt in f.__module__]
shard = os.environ.get('SUPRA_SHARD', '')
if shard:
    k, n = (int(x) for x in shard.split('/'))
    assert 1 <= k <= n, 'SUPRA_SHARD must be k/n with 1 <= k <= n'
    harness.RESULTS[:] = harness.RESULTS[k - 1 :: n]
    print('shard %d of %d: %d tests' % (k, n, len(harness.RESULTS)))
srv, base = harness.serve()
with sync_playwright() as pw:
    failed = harness.run(pw, base)
print('%d passed, %d failed' % (len(harness.RESULTS) - failed, failed))
sys.exit(1 if failed else 0)
