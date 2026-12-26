// Cloudflare Worker for sanrio-zip.9uuu95.workers.dev
// Serves dynamic SEO HTML pages for /post/:id and live /sitemap.xml from Supabase
// and from the DEFAULT_POSTS array embedded in the static index.html,
// while serving all other static assets (/, /assets/*, /robots.txt) via env.ASSETS.

const SITE_ORIGIN = 'https://sanrio-zip.9uuu95.workers.dev';
const SB_URL = 'https://cjcnoirdsdgphyokzktb.supabase.co';
const SB_KEY = 'sb_publishable_So5D2CHxAmVV8B5qzDnavA_fXy9rP7N';
const DEFAULT_POSTS_TTL_MS = 5 * 60 * 1000;

// In-isolate cache of DEFAULT_POSTS parsed from the deployed index.html.
let defaultPostsCache = { at: 0, posts: null };

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripSummary(s, max = 155) {
  const clean = String(s ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

// Markdown-ish portal post content -> plain text for meta description / og tags.
function mdToPlain(s) {
  return String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/[^\s)]+/g, ' ')
    .replace(/==([^=\n]+)==/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^\s*(?:#{1,6}\s*|>\s*|⚠️\s*|[-•]\s+)/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function mdSpan(s) {
  return s
    .replace(/==([^=\n]+)==/g, '<mark>$1</mark>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

// Input must already be HTML-escaped. Adds only known-safe tags/attributes.
function mdInline(escapedLine) {
  const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<)]+)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(escapedLine)) !== null) {
    out += mdSpan(escapedLine.slice(last, m.index));
    if (m[1] !== undefined) {
      out += `<a href="${m[2]}" target="_blank" rel="noopener">${mdSpan(m[1])}</a>`;
    } else {
      out += `<a href="${m[3]}" target="_blank" rel="noopener">${m[3]}</a>`;
    }
    last = re.lastIndex;
  }
  out += mdSpan(escapedLine.slice(last));
  return out;
}

// Renders the markdown-ish DEFAULT_POSTS content for the SEO post page.
// Every line is escaped first, so only the tags created here can appear.
function mdToHtml(raw) {
  const lines = String(raw ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('### ')) {
      out.push(`<h2 class="sub">${mdInline(esc(t.slice(4)))}</h2>`);
    } else if (t.startsWith('> ')) {
      out.push(`<div class="callout">${mdInline(esc(t.slice(2)))}</div>`);
    } else if (t.startsWith('⚠️')) {
      out.push(`<div class="warn">${mdInline(esc(t))}</div>`);
    } else if (t.startsWith('- ') || t.startsWith('• ')) {
      out.push(`<div class="li">${mdInline(esc(t.slice(2)))}</div>`);
    } else {
      out.push(`<div>${mdInline(esc(t))}</div>`);
    }
  }
  return out.join('\n      ');
}

async function sbGet(path) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
    },
  });
  if (!res.ok) return null;
  return res.json();
}

// Extracts the `const DEFAULT_POSTS = [ ... ];` array literal from index.html
// (the array body is JSON) and parses it. Bracket-matches strings so the array
// is found correctly even if the formatting changes.
function extractDefaultPosts(html) {
  const anchor = html.indexOf('const DEFAULT_POSTS');
  if (anchor < 0) return [];
  const start = html.indexOf('[', anchor);
  if (start < 0) return [];
  let depth = 0;
  let inStr = false;
  let escNext = false;
  let end = -1;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escNext) escNext = false;
      else if (ch === '\\') escNext = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
    } else if (ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return [];
  try {
    const arr = JSON.parse(html.slice(start, end + 1));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function normalizeDefaultPost(p) {
  let date = p.time ? String(p.time) : '';
  if (!date && p.date) {
    const dm = String(p.date).match(/^(\d{2})\.(\d{2})\.(\d{2})$/);
    date = dm ? `20${dm[1]}-${dm[2]}-${dm[3]}` : String(p.date);
  }
  const content = p.body !== undefined ? p.body : p.content || '';
  const comments = Array.isArray(p.comments)
    ? p.comments.map((c) => ({
        author: c.author || c.n || '익명',
        body: c.body !== undefined ? c.body : c.t || '',
        created_at: c.created_at || '',
      }))
    : [];
  return {
    id: p.id,
    title: p.title || '',
    content,
    author: p.author || '익명',
    cat: p.cat || '',
    board: p.board || p.cat || '커뮤니티',
    views: p.views || 0,
    likes: p.likes || 0,
    created_at: date,
    comments,
    isDefault: true,
  };
}

// Reads index.html through the ASSETS binding and returns the parsed
// DEFAULT_POSTS. The scheduled updater only edits index.html, so new posts
// show up on /post/:id and /sitemap.xml without touching this worker.
async function loadDefaultPosts(origin, env) {
  const now = Date.now();
  if (defaultPostsCache.posts && now - defaultPostsCache.at < DEFAULT_POSTS_TTL_MS) {
    return defaultPostsCache.posts;
  }
  try {
    let html = '';
    for (const p of ['/', '/index.html']) {
      let res = await env.ASSETS.fetch(new Request(new URL(p, origin).toString(), { method: 'GET' }));
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (loc) res = await env.ASSETS.fetch(new Request(new URL(loc, origin).toString(), { method: 'GET' }));
      }
      if (res.ok) {
        const text = await res.text();
        if (text.includes('const DEFAULT_POSTS')) {
          html = text;
          break;
        }
      }
    }
    if (!html) return defaultPostsCache.posts || [];
    const posts = extractDefaultPosts(html);
    if (posts.length) defaultPostsCache = { at: now, posts };
    return posts;
  } catch {
    return defaultPostsCache.posts || [];
  }
}

function renderPostPage(post, comments) {
  const url = `${SITE_ORIGIN}/post/${encodeURIComponent(post.id)}`;
  const title = `${post.title || '게시글'} | 산리오.zip`;
  const descSource = post.isDefault
    ? mdToPlain(post.content || '')
    : String(post.content || '').replace(/\s+/g, ' ').trim();
  const desc = stripSummary(descSource || `${post.title || '게시글'} - 산리오.zip 커뮤니티`);
  const parsedDate = post.created_at ? new Date(post.created_at) : null;
  const dateIso = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : '';
  const dateLabel = post.created_at ? String(post.created_at).slice(0, 10) : '';
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title || '게시글',
    description: desc,
    datePublished: dateIso || undefined,
    author: { '@type': 'Person', name: post.author || '익명' },
    publisher: { '@type': 'Organization', name: '산리오.zip', url: SITE_ORIGIN },
    mainEntityOfPage: url,
  }).replace(/</g, '\\u003c');
  const bodyHtml = post.isDefault ? mdToHtml(post.content || '') : esc(post.content || '');

  const cmtHtml = (comments || []).length
    ? comments
        .map(
          (c) => `<div class="cmt">
            <div class="cmt-meta"><strong>${esc(c.author || '익명')}</strong> · ${esc((c.created_at || '').slice(0, 10))}</div>
            <div class="cmt-body">${esc(c.body || '')}</div>
          </div>`
        )
        .join('')
    : '<p class="empty">아직 댓글이 없어요. 사이트에서 첫 댓글을 남겨 보세요!</p>';

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="산리오.zip" />
  <meta property="og:title" content="${esc(post.title || '게시글')}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:url" content="${esc(url)}" />
  <link rel="canonical" href="${esc(url)}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Pretendard", "Apple SD Gothic Neo", sans-serif; background: #FAF8FC; color: #241F31; line-height: 1.65; }
    .wrap { max-width: 720px; margin: 0 auto; padding: 20px 16px 60px; }
    .topbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
    .brand { font-size: 18px; font-weight: 900; color: #5E4BB5; text-decoration: none; }
    .back { font-size: 13px; font-weight: 700; color: #5E4BB5; text-decoration: none; background: #F1ECFF; padding: 7px 13px; border-radius: 999px; }
    .card { background: #FFFFFF; border: 1px solid #ECE7F3; border-radius: 18px; padding: 22px 20px; box-shadow: 0 6px 20px rgba(72, 54, 120, 0.05); }
    .badge { display: inline-block; font-size: 11.5px; font-weight: 800; color: #5E4BB5; background: #F1ECFF; padding: 3px 10px; border-radius: 999px; margin-bottom: 10px; }
    h1 { font-size: 21px; line-height: 1.38; margin: 0 0 10px; letter-spacing: -0.02em; }
    .meta { font-size: 12.5px; color: #7C738B; border-bottom: 1px solid #F0ECF5; padding-bottom: 14px; margin-bottom: 18px; }
    .content { font-size: 15px; word-break: break-word; min-height: 80px; }
    .content.plain { white-space: pre-wrap; }
    .content .sub { font-size: 16px; line-height: 1.45; margin: 18px 0 8px; letter-spacing: -0.01em; }
    .content .sub:first-child { margin-top: 0; }
    .content .li { position: relative; padding-left: 13px; margin: 4px 0; }
    .content .li::before { content: "·"; position: absolute; left: 2px; color: #5E4BB5; font-weight: 900; }
    .content .callout { background: #F6F2FF; border-left: 3px solid #5E4BB5; border-radius: 0 10px 10px 0; padding: 10px 12px; margin: 0 0 12px; }
    .content .warn { background: #FFF6E5; border-radius: 10px; padding: 9px 12px; margin: 12px 0 4px; font-size: 14px; }
    .content mark { background: #FFE9A8; color: inherit; padding: 0 2px; border-radius: 3px; }
    .content a { color: #5E4BB5; font-weight: 700; word-break: break-all; }
    .cta { margin-top: 24px; display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 46px; border-radius: 12px; background: #5E4BB5; color: #fff; font-weight: 800; text-decoration: none; font-size: 14.5px; }
    .cmts { margin-top: 20px; background: #FFFFFF; border: 1px solid #ECE7F3; border-radius: 18px; padding: 18px 20px; }
    .cmts h2 { font-size: 14.5px; margin: 0 0 12px; }
    .cmt { padding: 10px 0; border-top: 1px solid #F2EEF7; }
    .cmt:first-of-type { border-top: 0; padding-top: 0; }
    .cmt-meta { font-size: 12px; color: #7C738B; margin-bottom: 3px; }
    .cmt-body { font-size: 14px; white-space: pre-wrap; }
    .empty { font-size: 13px; color: #8A8296; margin: 0; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <a class="brand" href="/">산리오.zip</a>
      <a class="back" href="/">← 전체 목록</a>
    </div>
    <article class="card">
      <span class="badge">${esc(post.cat || post.board || '커뮤니티')}</span>
      <h1>${esc(post.title || '게시글')}</h1>
      <div class="meta">${esc(post.author || '익명')} · ${esc(dateLabel)} · 조회 ${Number(post.views || 0)} · 공감 ${Number(post.likes || 0)}</div>
      <div class="content${post.isDefault ? ' md' : ' plain'}">
      ${bodyHtml}
      </div>
      <a class="cta" href="/">산리오.zip에서 댓글 쓰기 · 최신 정보 보기</a>
    </article>
    <section class="cmts">
      <h2>댓글 ${(comments || []).length}</h2>
      ${cmtHtml}
    </section>
  </div>
</body>
</html>`;
}

function renderNotFoundPage() {
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>글을 찾을 수 없어요 | 산리오.zip</title>
  <meta name="robots" content="noindex" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Pretendard", sans-serif; background: #FAF8FC; color: #241F31; display: grid; place-items: center; min-height: 100vh; padding: 20px; text-align: center; }
    .box { background: #fff; border: 1px solid #ECE7F3; border-radius: 18px; padding: 28px 24px; max-width: 360px; }
    a { display: inline-block; margin-top: 14px; background: #5E4BB5; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-weight: 800; font-size: 14px; }
  </style>
</head>
<body>
  <div class="box">
    <h1 style="font-size:18px;margin:0 0 8px;">글을 찾을 수 없어요</h1>
    <p style="font-size:13.5px;color:#7C738B;margin:0;">삭제되었거나 잘못된 주소입니다.</p>
    <a href="/">산리오.zip 홈으로</a>
  </div>
</body>
</html>`;
}

function notFoundResponse() {
  return new Response(renderNotFoundPage(), {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' },
  });
}

function postResponse(html) {
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=300',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1) Dynamic SEO sitemap combining home + DEFAULT_POSTS (index.html) + live Supabase community posts
    if (pathname === '/sitemap.xml') {
      const today = new Date().toISOString().slice(0, 10);
      let rows = [];
      try {
        rows = (await sbGet('posts?select=id,created_at&order=created_at.desc&limit=500')) || [];
      } catch {}
      const defaults = await loadDefaultPosts(url.origin, env);
      const seen = new Set();
      const entries = [];
      const add = (id, lastmod) => {
        const key = String(id).replace(/^db-/, '');
        if (!key || seen.has(key)) return;
        seen.add(key);
        const lm = typeof lastmod === 'string' && /^\d{4}-\d{2}-\d{2}/.test(lastmod) ? lastmod.slice(0, 10) : today;
        entries.push({ id: key, lastmod: lm });
      };
      for (const r of rows) add(r.id, r.created_at);
      for (const p of defaults) {
        const n = normalizeDefaultPost(p);
        add(n.id, n.created_at);
      }
      const numOf = (s) => (/^\d+$/.test(s) ? Number(s) : -1);
      entries.sort((a, b) => {
        if (a.lastmod !== b.lastmod) return a.lastmod < b.lastmod ? 1 : -1;
        return numOf(b.id) - numOf(a.id);
      });
      const postUrls = entries
        .map(
          (e) => `  <url>\n    <loc>${SITE_ORIGIN}/post/${encodeURIComponent(e.id)}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`
        )
        .join('\n');
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${SITE_ORIGIN}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>${postUrls ? '\n' + postUrls : ''}
</urlset>`;
      return new Response(xml, {
        headers: {
          'content-type': 'application/xml; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      });
    }

    // 2) Dynamic SSR post detail page: /post/:id (accepts numeric id or db-:id)
    if (pathname === '/post' || pathname.startsWith('/post/')) {
      const m = pathname.match(/^\/post\/(?:db-)?(\d+)\/?$/);
      if (!m) return notFoundResponse();
      const id = m[1];
      // Supabase community posts take priority.
      let rows = null;
      let comments = [];
      try {
        rows = await sbGet(`posts?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
        if (rows && rows.length) {
          comments = (await sbGet(`comments?post_id=eq.${encodeURIComponent(id)}&select=*&order=created_at.asc`)) || [];
        }
      } catch {}
      if (rows && rows.length) {
        return postResponse(renderPostPage(rows[0], comments));
      }
      // Fallback to DEFAULT_POSTS parsed from the deployed index.html.
      const defaults = await loadDefaultPosts(url.origin, env);
      const found = defaults.find((p) => String(p.id) === id);
      if (found) {
        const post = normalizeDefaultPost(found);
        return postResponse(renderPostPage(post, post.comments));
      }
      return notFoundResponse();
    }

    // 3) Static assets (/, /assets/*, /robots.txt, etc.)
    return env.ASSETS.fetch(request);
  },
};
