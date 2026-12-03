#!/usr/bin/env python3
"""
Prerender every public route into real, crawlable HTML.

The site is a single-page app: index.html ships an empty <main> and draws each page
with JavaScript. Search engines and AI crawlers that do not run JavaScript, and
Google's first pass, therefore see nothing. This script loads each route in a real
browser, then writes a static copy of index.html with that route's rendered content
and its own <title>, description, canonical, Open Graph tags and schema already in
the raw HTML. The JavaScript still runs for visitors and takes over, so nothing
about how the site behaves changes.

Run after any content change or publish:   python3 scripts/prerender.py
Needs:  pip install playwright && playwright install chromium
"""
import json, os, re, shutil, subprocess, sys, time, threading, http.server
from datetime import date
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DOMAIN = 'https://francisjohn.co'
PORT = 8931
SRC = open(os.path.join(ROOT, 'app.html'), encoding='utf8').read()  # the app shell; index.html is now the static homepage
# Always rebuild the template from the current index.html (which may already be prerendered
# or freshly published from the dashboard): blank the rendered <main> and footer so the
# newest seed content is what gets rendered.
SRC = re.sub(r'(<main id="main" tabindex="-1">)[\s\S]*?(</main>)', r'\1\2', SRC, 1)
_head, _rest = SRC.split('</head>', 1)
_head = re.sub(r'<meta name="robots"[^>]*>\n?', '', _head)
_head = re.sub(r'<script type="application/ld\+json"[\s\S]*?</script>\n?', '', _head)
SRC = _head + '</head>' + _rest
SRC = re.sub(r'(<footer class="site" id="siteFooter">)[\s\S]*?(</footer>)', r'\1\2', SRC, 1)

m = re.search(r'<script type="application/json" id="seed">\s*([\s\S]*?)</script>', SRC)
seed = json.loads(m.group(1))

routes = ['/', '/marketplace', '/services', '/journal', '/systems', '/contact', '/resume']
routes += ['/systems/' + p['slug'] for p in seed.get('projects', []) if not (p.get('seo') or {}).get('noindex')]
routes += ['/journal/' + p['slug'] for p in seed.get('posts', [])
           if p.get('status') == 'published' and not (p.get('seo') or {}).get('noindex')]

# tiny static server with the same fallback Netlify uses
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/api/'):
            self.send_response(204); self.end_headers(); return
        body = SRC.encode('utf8')
        self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()

HEAD_PICK = r'''() => {
  const q = s => document.head.querySelector(s);
  const keep = [];
  document.head.querySelectorAll('meta[name="description"],meta[name="robots"],meta[property^="og:"],meta[name^="twitter:"],link[rel="canonical"],script[type="application/ld+json"]')
    .forEach(e => keep.push(e.outerHTML));
  return { title: document.title, tags: keep };
}'''

def build(html_shell, title, tags, main_html, footer_html):
    # edit ONLY the <head>; the page's own scripts contain similar-looking strings
    head, rest = html_shell.split('</head>', 1)
    head = re.sub(r'<title>[\s\S]*?</title>', lambda _: '<title>' + title.replace('&', '&amp;').replace('<', '&lt;') + '</title>', head, 1)
    head = re.sub(r'<meta name="description"[^>]*>\n?', '', head)
    head = re.sub(r'<link rel="canonical"[^>]*>\n?', '', head)
    head = re.sub(r'<meta property="og:[^>]*>\n?', '', head)
    head = re.sub(r'<meta name="twitter:[^>]*>\n?', '', head)
    head = head.replace('<meta name="theme-color"', '\n'.join(tags) + '\n<meta name="theme-color"', 1)
    rest = rest.replace('<main id="main" tabindex="-1"></main>', '<main id="main" tabindex="-1">' + main_html + '</main>', 1)
    rest = rest.replace('<footer class="site" id="siteFooter"></footer>', '<footer class="site" id="siteFooter">' + footer_html + '</footer>', 1)
    return head + '</head>' + rest

# clean old output so removed posts do not linger
for d in ('journal', 'systems', 'marketplace', 'services', 'contact', 'resume'):
    shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)

done, problems = [], []
with sync_playwright() as p:
    b = p.chromium.launch()
    for r in routes:
        pg = b.new_page(viewport={'width': 1280, 'height': 900})
        errs = []
        pg.on('pageerror', lambda e, errs=errs: errs.append(str(e)))
        pg.goto('http://127.0.0.1:%d%s' % (PORT, r), wait_until='load')
        pg.wait_for_timeout(1200)
        pg.evaluate("document.querySelectorAll('.rv').forEach(e=>e.classList.add('in'))")
        head = pg.evaluate(HEAD_PICK)
        main_html = pg.evaluate("document.getElementById('main').innerHTML")
        foot_html = pg.evaluate("document.getElementById('siteFooter').innerHTML")
        text_len = pg.evaluate("document.getElementById('main').innerText.length")
        canon = [t for t in head['tags'] if 'rel="canonical"' in t]
        want = DOMAIN + (r if r != '/' else '/')
        ok = bool(canon) and ('href="%s"' % want) in canon[0] and text_len > 200 and not errs
        if not ok: problems.append((r, text_len, canon[:1], errs[:1]))
        html = build(SRC, head['title'], head['tags'], main_html, foot_html)
        if r == '/':
            pg.close()
            continue  # the homepage is a hand-built static page now, never overwrite it
        dest = os.path.join(ROOT, r.lstrip('/'), 'index.html')
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        open(dest, 'w', encoding='utf8').write(html)
        done.append((r, text_len, head['title']))
        pg.close()
    b.close()
srv.shutdown()

# sitemap with every route
today = date.today().isoformat()
posts = {'/journal/' + p['slug']: p.get('date') or today for p in seed['posts']}
pri = {'/': '1.0', '/services': '0.9', '/marketplace': '0.9', '/journal': '0.8', '/systems': '0.7', '/contact': '0.6', '/resume': '0.4'}
rows = []
for r, _, _ in done:
    rows.append('  <url>\n    <loc>%s%s</loc>\n    <lastmod>%s</lastmod>\n    <priority>%s</priority>\n  </url>'
                % (DOMAIN, r, posts.get(r, today), pri.get(r, '0.7')))
open(os.path.join(ROOT, 'sitemap.xml'), 'w').write(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + '\n'.join(rows) + '\n</urlset>\n')

print('prerendered', len(done), 'routes')
for r, n, t in done: print('  %-60s %6d chars  %s' % (r, n, t[:60]))
if problems:
    print('\nPROBLEMS'); [print(' ', x) for x in problems]; sys.exit(1)
