"""Q2: try Supra on a separate test Supabase project, never the live one (docs/TESTING.md).

  python3 tools/test_project.py sql
      writes build/test-project.sql: every migration in order (schema.sql, then 002 onwards, as tests/sql/run.sh runs
      them), to paste once into the test project's SQL editor. It stops at once in a project that already has
      Supra's tables (the live project has them).

  python3 tools/test_project.py serve [--port 8000] [--lan]
      serves the site with Vercel's routes on http://localhost:8000, with config.test.js (the test project's URL and
      publishable key, never committed) in place of config.js. --lan also opens it to phones on the same Wi-Fi.
      Refuses to start without config.test.js, or when it names the live project from config.js.

Needs only Python 3."""
import http.server, os, re, socket, socketserver, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
TEST_CFG = os.path.join(ROOT, 'config.test.js')


def url_of(path):
    m = re.search(r"supabaseUrl:\s*'([^']*)'", open(path, encoding='utf-8').read())
    return m.group(1).rstrip('/') if m else ''


def migrations():
    # the same files and order as the SQL tests, each once
    run = open(os.path.join(ROOT, 'tests', 'sql', 'run.sh'), encoding='utf-8').read()
    out = []
    for f in re.findall(r'\.\./\.\./supabase/([\w.]+\.sql)', run):
        if f not in out:
            out.append(f)
    have = sorted(f for f in os.listdir(os.path.join(ROOT, 'supabase')) if re.match(r'^\d{3}_.*\.sql$', f))
    missing = [f for f in have if f not in out]
    if missing:
        sys.exit('tests/sql/run.sh does not run %s yet: add it there first' % ', '.join(missing))
    return out


GUARD = """-- Supra on a TEST project (python3 tools/test_project.py sql). Never paste this into the live project.
do $guard$ begin
  if to_regclass('public.events') is not null then
    raise exception 'This project already has Supra''s tables. Is it the live project? Nothing was changed.';
  end if;
end $guard$;
"""


def write_sql():
    files = migrations()
    os.makedirs(os.path.join(ROOT, 'build'), exist_ok=True)
    path = os.path.join(ROOT, 'build', 'test-project.sql')
    with open(path, 'w', encoding='utf-8') as out:
        out.write(GUARD)
        for f in files:
            out.write('\n-- ==== supabase/%s ====\n' % f)
            out.write(open(os.path.join(ROOT, 'supabase', f), encoding='utf-8').read())
            out.write('\n')
    print('Wrote %s (%d files, %d KB). Paste it into the TEST project: SQL editor > New query > Run.'
          % (os.path.relpath(path, ROOT), len(files), os.path.getsize(path) // 1024))


class Site(http.server.SimpleHTTPRequestHandler):
    cfg = b''

    def __init__(s, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def do_GET(s):
        p = s.path.split('?')[0]
        if p == '/config.js':
            s.send_response(200)
            s.send_header('Content-Type', 'text/javascript; charset=utf-8')
            s.send_header('Cache-Control', 'no-store')
            s.end_headers()
            s.wfile.write(s.cfg)
            return
        if p.startswith('/config.test') or p.startswith('/build/') or p.startswith('/new-art/') or '/.' in p:
            s.send_error(404)
            return
        q = '?' + s.path.split('?', 1)[1] if '?' in s.path else ''
        if re.match(r'^/(edit|e|r|f)/[\w-]+$', p) or p == '/app':
            s.path = '/app.html' + q
        elif p in ('/pricing', '/privacy', '/terms'):
            s.path = p + '.html' + q
        elif p in ('/', '/account'):
            s.path = '/index.html' + q
        return super().do_GET()

    def log_message(s, *a):
        pass


def serve(port, lan):
    if not os.path.exists(TEST_CFG):
        sys.exit('No config.test.js: copy config.js to config.test.js and put the TEST project\'s URL and '
                 'publishable key in it (docs/TESTING.md, step 2).')
    live, test = url_of(os.path.join(ROOT, 'config.js')), url_of(TEST_CFG)
    if not test or not test.startswith('https://'):
        sys.exit('config.test.js has no supabaseUrl.')
    if test == live:
        sys.exit('config.test.js names the live project (%s). Use the test project\'s URL.' % live)
    Site.cfg = open(TEST_CFG, 'rb').read()
    host = '0.0.0.0' if lan else '127.0.0.1'
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer((host, port), Site)
    srv.daemon_threads = True
    print('Supra with the test project (%s)' % test)
    print('  on this computer: http://localhost:%d' % port)
    if lan:
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(('10.255.255.255', 1))  # no packet is sent: this only picks the Wi-Fi address
            ip = s.getsockname()[0]
            s.close()
            print('  on a phone on the same Wi-Fi: http://%s:%d' % (ip, port))
        except OSError:
            pass
    print('Stop with Ctrl+C.', flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['sql']:
        write_sql()
    elif a[:1] == ['serve']:
        port = int(a[a.index('--port') + 1]) if '--port' in a else 8000
        serve(port, '--lan' in a)
    else:
        sys.exit(__doc__)
