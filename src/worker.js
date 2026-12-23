// Cloudflare Worker for sanrio-zip.9uuu95.workers.dev
// Serves dynamic SEO HTML pages for /post/:id and live /sitemap.xml from Supabase,
// while serving all static assets (/, /assets/*, /robots.txt) via env.ASSETS.

const SITE_ORIGIN = 'https://sanrio-zip.9uuu95.workers.dev';
const SB_URL = 'https://cjcnoirdsdgphyokzktb.supabase.co';
const SB_KEY = 'sb_publishable_So5D2CHxAmVV8B5qzDnavA_fXy9rP7N';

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

function renderPostPage(post, comments) {
  const url = `${SITE_ORIGIN}/post/${post.id}`;
  const title = `${post.title || '게시글'} | 산리오.zip`;
  const desc = stripSummary(post.content || `${post.title} - 산리오.zip 커뮤니티`);
  const dateIso = post.created_at ? new Date(post.created_at).toISOString() : '';
  const dateLabel = post.created_at ? post.created_at.slice(0, 10) : '';
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title || '게시글',
    description: desc,
    datePublished: dateIso || undefined,
    author: { '@type': 'Person', name: post.author || '익명' },
    publisher: { '@type': 'Organization', name: '산리오.zip', url: SITE_ORIGIN },
    mainEntityOfPage: url,
  });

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
    .content { font-size: 15px; white-space: pre-wrap; word-break: break-word; min-height: 80px; }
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
      <div class="content">${esc(post.content || '')}</div>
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1) Dynamic SEO sitemap combining home + live Supabase community posts
    if (pathname === '/sitemap.xml') {
      const today = new Date().toISOString().slice(0, 10);
      let rows = [];
      try {
        rows = (await sbGet('posts?select=id,created_at&order=created_at.desc&limit=500')) || [];
      } catch {}
      const postUrls = rows
        .map((r) => {
          const lastmod = (r.created_at || today).slice(0, 10);
          return `  <url>\n    <loc>${SITE_ORIGIN}/post/${encodeURIComponent(r.id)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`;
        })
        .join('\n');
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${SITE_ORIGIN}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
${postUrls}
</urlset>`;
      return new Response(xml, {
        headers: {
          'content-type': 'application/xml; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      });
    }

    // 2) Dynamic SSR post detail page: /post/:id (accepts numeric id or db-:id)
    const m = pathname.match(/^\/post\/(?:db-)?(\d+)\/?$/);
    if (m) {
      const id = m[1];
      let rows = null;
      let comments = [];
      try {
        rows = await sbGet(`posts?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
        if (rows && rows.length) {
          comments = (await sbGet(`comments?post_id=eq.${encodeURIComponent(id)}&select=*&order=created_at.asc`)) || [];
        }
      } catch {}
      if (!rows || !rows.length) {
        return new Response(renderNotFoundPage(), {
          status: 404,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return new Response(renderPostPage(rows[0], comments), {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=60, s-maxage=300',
        },
      });
    }

    // 3) Static assets (/, /assets/*, /robots.txt, etc.)
    return env.ASSETS.fetch(request);
  },
};
