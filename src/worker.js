// Cloudflare Worker for sanrio-zip.9uuu95.workers.dev
// Serves dynamic SEO HTML pages for /post/:id and /item/:id and a live /sitemap.xml
// from Supabase, the DEFAULT_POSTS array and the PRODUCTS array embedded in the
// static index.html, while serving all other static assets (/, /assets/*, /robots.txt)
// via env.ASSETS.

const SITE_ORIGIN = 'https://sanrio-zip.9uuu95.workers.dev';
const SB_URL = 'https://cjcnoirdsdgphyokzktb.supabase.co';
const SB_KEY = 'sb_publishable_So5D2CHxAmVV8B5qzDnavA_fXy9rP7N';
const DEFAULT_POSTS_TTL_MS = 5 * 60 * 1000;
const COUNTRY_LABEL = { KR: '한국', JP: '일본', CN: '중국' };

// In-isolate caches parsed from the deployed index.html (5 minute TTL).
let indexHtmlCache = { at: 0, html: '' };
let defaultPostsCache = { at: 0, posts: null };
let productsCache = { at: 0, products: null };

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

// Bracket-matches the array literal that follows `anchor` in html (the array body
// is JSON) and parses it. Strings are skipped so formatting changes are tolerated.
function extractJsonArray(html, anchor) {
  const at = html.indexOf(anchor);
  if (at < 0) return [];
  const start = html.indexOf('[', at);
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

// Extracts the `const DEFAULT_POSTS = [ ... ];` array literal from index.html.
function extractDefaultPosts(html) {
  return extractJsonArray(html, 'const DEFAULT_POSTS');
}

// Extracts the `const PRODUCTS = [ ... ];` array literal from index.html.
function extractProducts(html) {
  return extractJsonArray(html, 'const PRODUCTS');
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

// Reads index.html through the ASSETS binding (cached for 5 minutes). The scheduled
// updater only edits index.html, so new posts and products show up on /post/:id,
// /item/:id and /sitemap.xml without touching this worker.
async function loadIndexHtml(origin, env) {
  const now = Date.now();
  if (indexHtmlCache.html && now - indexHtmlCache.at < DEFAULT_POSTS_TTL_MS) {
    return indexHtmlCache.html;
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
        if (text.includes('const DEFAULT_POSTS') || text.includes('const PRODUCTS')) {
          html = text;
          break;
        }
      }
    }
    if (html) indexHtmlCache = { at: now, html };
    return html || indexHtmlCache.html || '';
  } catch {
    return indexHtmlCache.html || '';
  }
}

async function loadDefaultPosts(origin, env) {
  const now = Date.now();
  if (defaultPostsCache.posts && now - defaultPostsCache.at < DEFAULT_POSTS_TTL_MS) {
    return defaultPostsCache.posts;
  }
  try {
    const html = await loadIndexHtml(origin, env);
    if (!html) return defaultPostsCache.posts || [];
    const posts = extractDefaultPosts(html);
    if (posts.length) defaultPostsCache = { at: now, posts };
    return posts;
  } catch {
    return defaultPostsCache.posts || [];
  }
}

async function loadProducts(origin, env) {
  const now = Date.now();
  if (productsCache.products && now - productsCache.at < DEFAULT_POSTS_TTL_MS) {
    return productsCache.products;
  }
  try {
    const html = await loadIndexHtml(origin, env);
    if (!html) return productsCache.products || [];
    const products = extractProducts(html);
    if (products.length) productsCache = { at: now, products };
    return products;
  } catch {
    return productsCache.products || [];
  }
}

function renderPostPage(post, comments, relatedHtml = '') {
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
    '@graph': [
      {
        '@type': 'Article',
        headline: post.title || '게시글',
        description: desc,
        datePublished: dateIso || undefined,
        author: { '@type': 'Person', name: post.author || '익명' },
        publisher: { '@type': 'Organization', name: '산리오.zip', url: SITE_ORIGIN },
        mainEntityOfPage: url,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: '산리오.zip 커뮤니티', item: `${SITE_ORIGIN}/#board` },
          { '@type': 'ListItem', position: 3, name: post.title || '게시글', item: url },
        ],
      },
    ],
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
    .related { margin-top: 20px; background: #FFFFFF; border: 1px solid #ECE7F3; border-radius: 18px; padding: 18px 20px; }
    .related h2 { font-size: 14.5px; margin: 0 0 10px; }
    .related a { display: block; padding: 10px 0; border-top: 1px solid #F2EEF7; color: #241F31; text-decoration: none; font-size: 14px; font-weight: 700; line-height: 1.45; }
    .related a:first-of-type { border-top: 0; padding-top: 2px; }
    .related a:hover { color: #5E4BB5; }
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
    ${relatedHtml}
    <section class="cmts">
      <h2>댓글 ${(comments || []).length}</h2>
      ${cmtHtml}
    </section>
  </div>
</body>
</html>`;
}

function isHttpUrl(s) {
  return /^https?:\/\//i.test(String(s ?? ''));
}

function productPath(p) {
  return `/item/${encodeURIComponent(String(p.id))}`;
}

function productUrl(p) {
  return `${SITE_ORIGIN}${productPath(p)}`;
}

// Parses a YYYY-MM-DD (or YYYY-MM) date out of a product's date text for sitemap
// lastmod. Future dates and unparseable text fall back to today.
function parseItemLastmod(dateText, today) {
  const s = String(dateText ?? '');
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const d = `${m[1]}-${m[2]}-${m[3]}`;
    if (ok(d)) return d <= today ? d : today;
  }
  m = s.match(/(\d{4})-(\d{2})(?!\d)/);
  if (m) {
    const d = `${m[1]}-${m[2]}-01`;
    if (ok(d)) return d <= today ? d : today;
  }
  m = s.match(/(\d{4})년\s*(\d{1,2})월/);
  if (m) {
    const d = `${m[1]}-${String(m[2]).padStart(2, '0')}-01`;
    if (ok(d)) return d <= today ? d : today;
  }
  return today;
}

// Picks up to `max` products sharing characters / country / tag with p, then fills
// from the rest of the list so every item page links to at least 4 others.
function pickRelatedProducts(all, p, max = 6) {
  const cur = new Set(Array.isArray(p.chars) ? p.chars : []);
  const scored = [];
  for (const x of all) {
    if (!x || String(x.id) === String(p.id)) continue;
    const xs = Array.isArray(x.chars) ? x.chars : [];
    let overlap = 0;
    for (const c of xs) if (cur.has(c)) overlap++;
    const score = overlap * 4 + (x.country === p.country ? 2 : 0) + (x.tag === p.tag ? 1 : 0);
    if (score > 0) scored.push({ x, score, idx: scored.length });
  }
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const out = scored.slice(0, max).map((o) => o.x);
  if (out.length < 4) {
    for (const x of all) {
      if (!x || String(x.id) === String(p.id)) continue;
      if (out.some((o) => String(o.id) === String(x.id))) continue;
      out.push(x);
      if (out.length >= 4) break;
    }
  }
  return out;
}

async function buildPostRelatedHtml(post, origin, env) {
  try {
    const [defaults, products] = await Promise.all([
      loadDefaultPosts(origin, env),
      loadProducts(origin, env),
    ]);
    const links = [];
    const seen = new Set([`/post/${String(post.id)}`]);
    for (const d of defaults) {
      if (links.length >= 2) break;
      if (String(d.id) === String(post.id)) continue;
      const href = `/post/${encodeURIComponent(String(d.id))}`;
      if (seen.has(href)) continue;
      seen.add(href);
      links.push({ href, label: d.title || `게시글 ${d.id}` });
    }
    for (const p of products) {
      if (links.length >= 4) break;
      const href = productPath(p);
      if (seen.has(href)) continue;
      seen.add(href);
      links.push({ href, label: p.title || String(p.id) });
    }
    if (!links.length) return '';
    return `<section class="related">
      <h2>관련 소식·상품</h2>
      ${links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join('\n      ')}
    </section>`;
  } catch {
    return '';
  }
}

function renderItemPage(p, allProducts, latestPostId) {
  const url = productUrl(p);
  const country = COUNTRY_LABEL[p.country] || p.country || '';
  const chars = Array.isArray(p.chars) ? p.chars.filter(Boolean) : [];
  const title = p.title || '산리오 상품';
  const summaryPlain = mdToPlain(p.summary || '');
  const factLine = [
    country ? `국가 ${country}` : '',
    p.tag ? `분류 ${p.tag}` : '',
    p.date ? `발매 ${p.date}` : '',
    p.price ? `가격 ${p.price}` : '',
    p.statusLabel ? `상태 ${p.statusLabel}` : '',
    chars.length ? `캐릭터 ${chars.join('·')}` : '',
  ].filter(Boolean).join(' · ');
  const desc = stripSummary(summaryPlain || `${title} — ${factLine}`);
  const img = isHttpUrl(p.img) ? p.img : '';
  const productLd = {
    '@type': 'Product',
    name: title,
    description: desc,
    url,
    brand: { '@type': 'Brand', name: '산리오' },
  };
  if (img) productLd.image = [img];
  if (p.tag) productLd.category = p.tag;
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      productLd,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: '산리오 신상품', item: `${SITE_ORIGIN}/#items` },
          { '@type': 'ListItem', position: 3, name: title, item: url },
        ],
      },
    ],
  }).replace(/</g, '\\u003c');
  const badgeHtml = [
    country ? `<span class="badge">${esc(country)}</span>` : '',
    p.tag ? `<span class="badge alt">${esc(p.tag)}</span>` : '',
    p.statusLabel ? `<span class="badge alt">${esc(p.statusLabel)}</span>` : '',
  ].join('');
  const chipHtml = chars.map((c) => `<span class="chip">${esc(c)}</span>`).join('');
  const mediaHtml = img
    ? `<div class="media"><img src="${esc(img)}" alt="${esc(title)}" referrerpolicy="no-referrer" loading="lazy" />${p.credit ? `<div class="credit">${esc(p.credit)}</div>` : ''}</div>`
    : `<div class="media noimg"><span>이미지 준비 중</span>${p.credit ? `<div class="credit">${esc(p.credit)}</div>` : ''}</div>`;
  const related = pickRelatedProducts(allProducts || [], p, 6);
  const relatedHtml = related.length
    ? `<section class="related">
      <h2>관련 상품</h2>
      <div class="rel-list">${related.map((r) => `<a class="rel" href="${esc(productPath(r))}"><span class="rel-badge">${esc(COUNTRY_LABEL[r.country] || r.country || '')} · ${esc(r.tag || '')}</span><span class="rel-title">${esc(r.title || r.id)}</span><span class="rel-meta">${esc(r.date || '')} · ${esc(r.price || '')}</span></a>`).join('')}</div>
    </section>`
    : '';
  const latestHref = latestPostId ? `/post/${encodeURIComponent(latestPostId)}` : '/#board';
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(title)} | 산리오.zip</title>
  <meta name="description" content="${esc(desc)}" />
  <meta property="og:type" content="product" />
  <meta property="og:site_name" content="산리오.zip" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:url" content="${esc(url)}" />
  ${img ? `<meta property="og:image" content="${esc(img)}" />` : ''}
  <meta name="twitter:card" content="summary_large_image" />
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
    .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .badge { display: inline-block; font-size: 11.5px; font-weight: 800; color: #5E4BB5; background: #F1ECFF; padding: 3px 10px; border-radius: 999px; }
    .badge.alt { color: #7C4A00; background: #FFF3DC; }
    h1 { font-size: 22px; line-height: 1.38; margin: 0 0 12px; letter-spacing: -0.02em; }
    .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; border-top: 1px solid #F0ECF5; border-bottom: 1px solid #F0ECF5; padding: 12px 0; margin-bottom: 12px; font-size: 13px; }
    .facts div { min-width: 0; }
    .facts span { display: block; font-size: 11px; font-weight: 800; color: #8A8296; letter-spacing: 0.02em; }
    .facts strong { font-weight: 700; word-break: break-word; }
    .chips { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 14px; }
    .chip { font-size: 11.5px; font-weight: 700; color: #57534E; background: #F5F3F8; padding: 3px 9px; border-radius: 999px; }
    .media { position: relative; border: 1px solid #ECE7F3; border-radius: 14px; overflow: hidden; background: #fff; aspect-ratio: 4 / 3; display: flex; align-items: center; justify-content: center; margin-bottom: 16px; }
    .media img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .media.noimg { background: #F8F6FC; color: #8A8296; font-size: 13px; font-weight: 700; }
    .credit { position: absolute; right: 8px; bottom: 6px; font-size: 10.5px; color: #8A8296; background: rgba(255,255,255,0.86); padding: 1px 6px; border-radius: 6px; }
    .content { font-size: 15px; word-break: break-word; }
    .content .sub { font-size: 16px; line-height: 1.45; margin: 18px 0 8px; letter-spacing: -0.01em; }
    .content .sub:first-child { margin-top: 0; }
    .content .li { position: relative; padding-left: 13px; margin: 4px 0; }
    .content .li::before { content: "·"; position: absolute; left: 2px; color: #5E4BB5; font-weight: 900; }
    .content .callout { background: #F6F2FF; border-left: 3px solid #5E4BB5; border-radius: 0 10px 10px 0; padding: 10px 12px; margin: 0 0 12px; }
    .content .warn { background: #FFF6E5; border-radius: 10px; padding: 9px 12px; margin: 12px 0 4px; font-size: 14px; }
    .content mark { background: #FFE9A8; color: inherit; padding: 0 2px; border-radius: 3px; }
    .content a { color: #5E4BB5; font-weight: 700; word-break: break-all; }
    .cta { margin-top: 20px; display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 46px; border-radius: 12px; background: #5E4BB5; color: #fff; font-weight: 800; text-decoration: none; font-size: 14.5px; }
    .related { margin-top: 20px; background: #FFFFFF; border: 1px solid #ECE7F3; border-radius: 18px; padding: 18px 20px; }
    .related h2 { font-size: 14.5px; margin: 0 0 10px; }
    .rel-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .rel { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border: 1px solid #F0ECF5; border-radius: 12px; text-decoration: none; color: #241F31; background: #FCFBFE; min-width: 0; }
    .rel:hover { border-color: #CFC3F2; }
    .rel-badge { font-size: 10.5px; font-weight: 800; color: #5E4BB5; }
    .rel-title { font-size: 13px; font-weight: 800; line-height: 1.4; word-break: break-word; }
    .rel-meta { font-size: 11px; color: #8A8296; word-break: break-word; }
    .backlinks { margin-top: 16px; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
    .backlinks a { font-size: 12.5px; font-weight: 700; color: #5E4BB5; text-decoration: none; background: #F1ECFF; padding: 7px 13px; border-radius: 999px; }
    .disclaimer { margin-top: 18px; font-size: 11.5px; color: #8A8296; text-align: center; line-height: 1.6; }
    @media (max-width: 520px) { .rel-list { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <a class="brand" href="/">산리오.zip</a>
      <a class="back" href="/">← 전체 목록</a>
    </div>
    <article class="card">
      <div class="badges">${badgeHtml}</div>
      <h1>${esc(title)}</h1>
      <div class="facts">
        <div><span>발매·일정</span><strong>${esc(p.date || '미정')}</strong></div>
        <div><span>가격</span><strong>${esc(p.price || '판매처 확인')}</strong></div>
        <div><span>국가·분류</span><strong>${esc([country, p.tag].filter(Boolean).join(' · ') || '-')}</strong></div>
        <div><span>상태</span><strong>${esc(p.statusLabel || '-')}</strong></div>
      </div>
      ${chipHtml ? `<div class="chips">${chipHtml}</div>` : ''}
      ${mediaHtml}
      <div class="content md">
      ${p.summary ? mdToHtml(p.summary) : ''}
      </div>
      ${isHttpUrl(p.url) ? `<a class="cta" href="${esc(p.url)}" target="_blank" rel="noopener">공식 판매처·공지 보기 ↗</a>` : ''}
    </article>
    ${relatedHtml}
    <nav class="backlinks">
      <a href="/">산리오.zip 홈</a>
      <a href="/#items">산리오 신상품 더 보기</a>
      <a href="${esc(latestHref)}">최신 소식 보기</a>
    </nav>
    <p class="disclaimer">산리오.zip은 팬이 운영하는 비공식 정보 사이트입니다. 실제 일정·가격·재고는 공식 판매처에서 확인해 주세요.</p>
  </div>
</body>
</html>`;
}

function renderNotFoundPage(title = '글을 찾을 수 없어요', message = '삭제되었거나 잘못된 주소입니다.') {
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(title)} | 산리오.zip</title>
  <meta name="robots" content="noindex" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Pretendard", sans-serif; background: #FAF8FC; color: #241F31; display: grid; place-items: center; min-height: 100vh; padding: 20px; text-align: center; }
    .box { background: #fff; border: 1px solid #ECE7F3; border-radius: 18px; padding: 28px 24px; max-width: 360px; }
    a { display: inline-block; margin-top: 14px; background: #5E4BB5; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-weight: 800; font-size: 14px; }
  </style>
</head>
<body>
  <div class="box">
    <h1 style="font-size:18px;margin:0 0 8px;">${esc(title)}</h1>
    <p style="font-size:13.5px;color:#7C738B;margin:0;">${esc(message)}</p>
    <a href="/">산리오.zip 홈으로</a>
  </div>
</body>
</html>`;
}

function notFoundResponse(title, message) {
  return new Response(renderNotFoundPage(title, message), {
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
      const [defaults, products] = await Promise.all([
        loadDefaultPosts(url.origin, env),
        loadProducts(url.origin, env),
      ]);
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
          (e) => `  <url>\n    <loc>${esc(`${SITE_ORIGIN}/post/${encodeURIComponent(e.id)}`)}</loc>\n    <lastmod>${esc(e.lastmod)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`
        )
        .join('\n');
      const itemSeen = new Set();
      const itemEntries = [];
      for (const p of products) {
        const id = String(p && p.id != null ? p.id : '').trim();
        if (!id || itemSeen.has(id)) continue;
        itemSeen.add(id);
        itemEntries.push({ id, lastmod: parseItemLastmod(p.date, today) });
      }
      const itemUrls = itemEntries
        .map(
          (e) => `  <url>\n    <loc>${esc(`${SITE_ORIGIN}/item/${encodeURIComponent(e.id)}`)}</loc>\n    <lastmod>${esc(e.lastmod)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
        )
        .join('\n');
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${esc(`${SITE_ORIGIN}/`)}</loc>
    <lastmod>${esc(today)}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>${postUrls ? '\n' + postUrls : ''}${itemUrls ? '\n' + itemUrls : ''}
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
      let post = null;
      let comments = [];
      // Supabase community posts take priority.
      try {
        const rows = await sbGet(`posts?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
        if (rows && rows.length) {
          post = rows[0];
          comments = (await sbGet(`comments?post_id=eq.${encodeURIComponent(id)}&select=*&order=created_at.asc`)) || [];
        }
      } catch {}
      if (!post) {
        // Fallback to DEFAULT_POSTS parsed from the deployed index.html.
        const defaults = await loadDefaultPosts(url.origin, env);
        const found = defaults.find((p) => String(p.id) === id);
        if (found) {
          post = normalizeDefaultPost(found);
          comments = post.comments;
        }
      }
      if (!post) return notFoundResponse();
      const relatedHtml = await buildPostRelatedHtml(post, url.origin, env);
      return postResponse(renderPostPage(post, comments, relatedHtml));
    }

    // 3) Dynamic SSR product detail page: /item/:id (PRODUCTS in index.html)
    if (pathname === '/item' || pathname.startsWith('/item/')) {
      const miss = () => notFoundResponse('상품을 찾을 수 없어요', '삭제되었거나 잘못된 상품 주소입니다.');
      const m = pathname.match(/^\/item\/([^/]+)\/?$/);
      if (!m) return miss();
      let id = m[1];
      try {
        id = decodeURIComponent(id);
      } catch {}
      const products = await loadProducts(url.origin, env);
      const product = products.find((p) => String(p.id) === id);
      if (!product) return miss();
      const defaults = await loadDefaultPosts(url.origin, env);
      const latestPostId = defaults.length ? String(defaults[0].id) : '';
      return postResponse(renderItemPage(product, products, latestPostId));
    }

    // 4) Static assets (/, /assets/*, /robots.txt, etc.)
    return env.ASSETS.fetch(request);
  },
};
