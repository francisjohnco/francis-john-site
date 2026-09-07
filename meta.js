// Netlify Edge Function — runs BEFORE redirects, so it reliably injects
// correct per-page <title>, description, canonical and Open Graph tags into
// the HTML for every route. This fixes the SPA duplicate-content problem where
// every URL otherwise served the same homepage <head>, which blocks indexing.
//
// Unlike the old bot-sniffing function, this runs for everyone (humans + crawlers)
// and cannot be shortcut by the /* -> /index.html rewrite, because edge functions
// execute first in Netlify's pipeline.

const SITE = 'https://francisjohn.co';

const esc = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const SUFFIX = 'Francis John';

// Static route metadata (kept in sync with the app's Head.set calls).
const ROUTES = {
  '': {
    title: 'Local SEO & Google Business Profile Help — Sioux Falls | Francis John',
    description:
      'Revenue recovery for local businesses. The RevenueIQ diagnostic scores your visibility, authority, reputation, and retention, and shows exactly where you\u2019re losing money.',
    type: 'website',
  },
  marketplace: {
    title: 'Marketplace — The Visibility Engines | ' + SUFFIX,
    description:
      'The niche marketplaces I\u2019ve built \u2014 ranked, trafficked, and cited by AI. Clients plug into visibility and authority that already exists.',
    type: 'website',
  },
  services: {
    title: 'The RevenueIQ Diagnostic \u2014 find your revenue leak | ' + SUFFIX,
    description:
      'A paid diagnostic that scores your four revenue engines and shows exactly where your local business is losing money \u2014 and what to fix first.',
    type: 'website',
  },
  journal: {
    title: 'Journal \u2014 ' + SUFFIX,
    description:
      'Working notes on local search, Google Business Profile, AI search, and the parts of marketing that actually move the phone.',
    type: 'website',
  },
  systems: {
    title: 'Systems \u2014 ' + SUFFIX,
    description: 'The systems I build and run: visibility, reputation, and local discovery.',
    type: 'website',
  },
  contact: {
    title: 'Contact \u2014 ' + SUFFIX,
    description: 'Tell me your market and town. I\u2019ll show you where you\u2019re losing customers.',
    type: 'website',
  },
  resume: {
    title: 'R\u00e9sum\u00e9 \u2014 ' + SUFFIX,
    description: 'Capabilities, roles, and education.',
    type: 'website',
  },
};

async function metaForPath(path, origin) {
  const clean = path.replace(/\/+$/, '') || '/';
  const seg = clean.split('/').filter(Boolean);

  // journal article — fetch the content record to get the real title/excerpt
  if (seg[0] === 'journal' && seg[1]) {
    let post = null;
    try {
      const res = await fetch(origin + '/api/content', { headers: { 'x-prerender': '1' } });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.posts)) {
          post = data.posts.find((p) => p.slug === seg[1]);
        }
      }
    } catch (e) {
      /* fall through to seed below */
    }
    if (post) {
      return {
        title: (post.seo && post.seo.title) || post.title + ' \u2014 ' + SUFFIX,
        description:
          (post.seo && post.seo.description) || post.excerpt || '',
        canonical: SITE + '/journal/' + post.slug,
        image: post.cover || '',
        type: 'article',
        noindex: (post.seo && post.seo.noindex) || post.status !== 'published',
      };
    }
    // fall through — generic journal meta if the post isn't found
  }

  if (seg.length === 0) {
    return { ...ROUTES[''], canonical: SITE + '/' };
  }
  if (ROUTES[seg[0]]) {
    return { ...ROUTES[seg[0]], canonical: SITE + '/' + seg[0] };
  }
  return {
    title: SUFFIX,
    description: ROUTES[''].description,
    canonical: SITE + clean,
    type: 'website',
  };
}

function tagsFor(meta) {
  const t = [];
  t.push(`<title>${esc(meta.title)}</title>`);
  t.push(`<meta name="description" content="${esc(meta.description)}">`);
  t.push(`<link rel="canonical" href="${esc(meta.canonical)}">`);
  if (meta.noindex) t.push('<meta name="robots" content="noindex">');
  t.push(`<meta property="og:title" content="${esc(meta.title)}">`);
  t.push(`<meta property="og:description" content="${esc(meta.description)}">`);
  t.push(`<meta property="og:url" content="${esc(meta.canonical)}">`);
  t.push(`<meta property="og:type" content="${esc(meta.type || 'website')}">`);
  t.push('<meta property="og:site_name" content="Francis John">');
  if (meta.image) t.push(`<meta property="og:image" content="${esc(meta.image)}">`);
  t.push(`<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`);
  t.push(`<meta name="twitter:title" content="${esc(meta.title)}">`);
  t.push(`<meta name="twitter:description" content="${esc(meta.description)}">`);
  if (meta.image) t.push(`<meta name="twitter:image" content="${esc(meta.image)}">`);
  return '\n' + t.map((x) => '    ' + x).join('\n') + '\n';
}

export default async (request, context) => {
  const url = new URL(request.url);
  const path = url.pathname;

  // Only process page navigations. Skip assets, API, functions, files.
  if (
    path.startsWith('/api/') ||
    path.startsWith('/.netlify/') ||
    /\.[a-z0-9]+$/i.test(path) // anything with a file extension
  ) {
    return; // let Netlify handle normally
  }

  // Get the base HTML (the SPA shell).
  const response = await context.next();
  const ctype = response.headers.get('content-type') || '';
  if (!ctype.includes('text/html')) return response;

  let html = await response.text();
  const meta = await metaForPath(path, url.origin);
  const block = tagsFor(meta);

  // Strip existing title/description/canonical, then inject ours right after <head>.
  html = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["']description["'][^>]*>/i, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/i, '');
  html = html.replace(/<head([^>]*)>/i, (m, attrs) => `<head${attrs}>${block}`);

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
    },
  });
};

export const config = { path: '/*', excludedPath: ['/api/*', '/.netlify/*'] };
