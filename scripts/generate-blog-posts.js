// Generates a real static HTML file per blog post at
// insights/post/<slug>/index.html, so each post ships with its actual
// title/description/image already baked into the raw HTML (needed for
// social share previews and any crawler that doesn't execute JavaScript).
//
// The shared template at insights/post/index.html still works exactly as
// before for old #slug hash links - this script only adds new files, it
// doesn't change how that template renders.
//
// It also rewrites sitemap.xml at the site root (the fixed pages in
// SITEMAP_STATIC_PAGES plus one entry per published post), so the sitemap
// stays in step with the sheet every time this script runs.
//
// Run with: node scripts/generate-blog-posts.js

const fs = require('fs');
const path = require('path');

const GOOGLE_SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSP089cptBQQqPgcBh3XxtpnHHTzn0J-oYIZWLal_3ZCkx6T23cdC94aLCc-kLMeNV3k4GgZ0yZBD5O/pub?gid=0&single=true&output=csv';
const SITE_URL = 'https://everyaisle.com';
const TEMPLATE_PATH = path.join(__dirname, '..', 'insights', 'post', 'index.html');
const OUTPUT_ROOT = path.join(__dirname, '..', 'insights', 'post');
const SITEMAP_PATH = path.join(__dirname, '..', 'sitemap.xml');

// Public pages listed in sitemap.xml besides the blog posts. Add a page here
// when it goes live. Leave out templates (/insights/post/, /insights/category/),
// /partials/, /error.html and asset folders.
const SITEMAP_STATIC_PAGES = [
  '/',
  '/products/',
  '/whyeveryaisle/',
  '/ourstory/',
  '/ourteam/',
  '/insights/',
  '/bookdemo/',
  '/contactus/',
  '/privacy/',
  '/terms/'
];

// Mirrors FALLBACK_META_TITLES in insights/post/index.html. Keep in sync
// until every listed slug has a real metaTitle filled in on the sheet.
const FALLBACK_META_TITLES = {
  'meal-planning-front-door': "Why Meal Planning Is Grocery's New Front Door",
  'breez-ai-awg-innovation-showcase': 'AWG Innovation Showcase: The Right Room, Right Time',
  'associated-wholesale-grocers-launches-ai-shopping-assistant-wide-scale-deployment': 'AWG Launches AI Shopping Assistant Company-Wide',
  'associated-wholesale-grocers-deploy-ai-platform': 'AWG Deploying SmartMeals AI Platform',
  'harps-breez-ai-launch': 'Harps Deploys SmartMeals™ Across 150+ Stores',
  'breez-ai-awg-showcase-takeaways': 'What the AWG Showcase Revealed About Grocery AI',
  'local-grocers-are-having-a-moment-how-can-they-capitalize-on-it': 'How Local Grocers Can Capitalize on Their Moment',
  'AWG-SmartMeals-Featured-In-Grocery-Dives-2026-AI-Industry-Roundup': "AWG SmartMeals Featured in Grocery Dive's AI Roundup",
  'Breez-AI-Appoints-Former-AWG-CEO-David-Smith-as-chairman-of-the-board': 'Breez AI Appoints David Smith as Board Chairman',
  'Breez-AI-Appoints-Former-AWG-CEO-Smith-Board-Chairman': 'Breez AI Appoints Smith as Board Chairman',
  'AWG-CFO-Gary-Koch-Joins-Breez-AI-Board-as-Company-Continues-to-Build-Leadership-Team': 'AWG CFO Gary Koch Joins Breez AI Board',
  'Breez-AI-to-More-than-Quadruple-Its-Active-Store-Count-by-August-as-Independent-Grocers-Accelerate-Adoption-of-AI-Shopping-Experiences': 'Breez AI Set to Quadruple Store Count by August',
  'breez-ai-rebrands-as-everyaisle-and-expands-its-ai-personalization-platform': 'Breez AI Rebrands as EVERYAISLE™'
};

// Same hand-rolled CSV parser as the site's client-side JS (handles quoted
// multi-line fields), ported as-is so behavior matches exactly.
function parseCSV(csv) {
  const posts = [];
  let pos = 0;

  function readField() {
    let field = '';
    let inQuotes = false;

    if (csv[pos] === '"') {
      inQuotes = true;
      pos++;
    }

    while (pos < csv.length) {
      const char = csv[pos];

      if (inQuotes) {
        if (char === '"') {
          if (csv[pos + 1] === '"') {
            field += '"';
            pos += 2;
          } else {
            pos++;
            inQuotes = false;
          }
        } else {
          field += char;
          pos++;
        }
      } else {
        if (char === ',' || char === '\n' || char === '\r') {
          break;
        }
        field += char;
        pos++;
      }
    }

    return field.trim();
  }

  function readRow() {
    const fields = [];
    while (pos < csv.length) {
      fields.push(readField());

      if (csv[pos] === ',') {
        pos++;
      } else if (csv[pos] === '\r') {
        pos++;
        if (csv[pos] === '\n') pos++;
        break;
      } else if (csv[pos] === '\n') {
        pos++;
        break;
      } else {
        break;
      }
    }
    return fields;
  }

  const headers = readRow().map(h => (h === 'publishedDate' ? 'publishDate' : h));

  while (pos < csv.length) {
    while (pos < csv.length && (csv[pos] === '\n' || csv[pos] === '\r')) {
      pos++;
    }
    if (pos >= csv.length) break;

    const values = readRow();
    if (values.length === 0 || (values.length === 1 && values[0] === '')) continue;

    const post = {};
    headers.forEach((header, index) => {
      post[header] = values[index] || '';
    });

    if (post.published && post.published.toUpperCase() === 'TRUE') {
      posts.push(post);
    }
  }

  return posts;
}

const GENERATED_MARKER = '<!-- Generated by scripts/generate-blog-posts.js - edit insights/post/index.html instead -->';

function escapeAttr(str) {
  return String(str || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Sheet dates are M/D/YYYY; sitemap <lastmod> wants YYYY-MM-DD. Returns null
// for anything unrecognised so a bad cell drops <lastmod> instead of
// publishing an invalid date.
function toSitemapDate(value) {
  const v = String(value || '').trim();
  let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function buildSitemap(posts) {
  const entries = SITEMAP_STATIC_PAGES.map(p => `  <url><loc>${escapeXml(SITE_URL + p)}</loc></url>`);
  const sorted = [...posts].sort((a, b) => (toSitemapDate(b.publishDate) || '').localeCompare(toSitemapDate(a.publishDate) || ''));
  for (const post of sorted) {
    const loc = escapeXml(`${SITE_URL}/insights/post/${post.slug}/`);
    const lastmod = toSitemapDate(post.publishDate);
    entries.push(lastmod
      ? `  <url><loc>${loc}</loc><lastmod>${lastmod}</lastmod></url>`
      : `  <url><loc>${loc}</loc></url>`);
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.join('\n') + '\n</urlset>\n';
}

// split/join instead of String.replace so "$" in sheet content is never
// treated as a replacement pattern. Throws if the template anchor is gone,
// so a template edit can't silently produce pages with placeholder metadata.
function replaceAll(html, anchor, value) {
  if (!html.includes(anchor)) {
    throw new Error(`Template anchor not found: ${anchor}`);
  }
  return html.split(anchor).join(value);
}

function buildPage(template, post) {
  const metaTitle = (post.metaTitle && post.metaTitle.trim()) || FALLBACK_META_TITLES[post.slug] || post.title;
  const titleTag = escapeAttr(`${metaTitle} | EVERYAISLE`);
  const description = escapeAttr(post.excerpt || '');
  const image = escapeAttr(post.featuredImage || `${SITE_URL}/content/og/everyaisle-og.png`);
  const url = escapeAttr(`${SITE_URL}/insights/post/${post.slug}/`);

  let html = template;
  html = replaceAll(html, '<!DOCTYPE html>', `<!DOCTYPE html>\n${GENERATED_MARKER}`);
  html = replaceAll(html, '<title>Title | EVERYAISLE</title>', `<title>${titleTag}</title>`);
  // Appears 3x: meta description, og:description, twitter:description.
  html = replaceAll(html, 'News, insights, and resources from EVERYAISLE on AI-powered grocery and personalized shopping.', description);
  html = replaceAll(html, 'content="Title | EVERYAISLE"', `content="${titleTag}"`);
  html = replaceAll(html, 'content="https://everyaisle.com/content/og/everyaisle-og.png"', `content="${image}"`);
  html = replaceAll(html, '<meta property="og:type" content="article">',
    `<meta property="og:type" content="article">\n  <link rel="canonical" href="${url}">\n  <meta property="og:url" content="${url}">`);
  return html;
}

async function main() {
  console.log('Fetching sheet CSV...');
  const response = await fetch(GOOGLE_SHEET_CSV_URL);
  if (!response.ok) throw new Error(`Failed to fetch sheet: ${response.status}`);
  const csv = await response.text();

  const posts = parseCSV(csv);
  console.log(`Found ${posts.length} published post(s).`);

  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const slugs = new Set();
  const sitemapPosts = [];

  for (const post of posts) {
    if (!post.slug) {
      console.warn('Skipping row with empty slug:', post.title);
      continue;
    }
    slugs.add(post.slug);
    sitemapPosts.push(post);
    const html = buildPage(template, post);
    const dir = path.join(OUTPUT_ROOT, post.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    console.log(`Generated insights/post/${post.slug}/index.html`);
  }

  // Remove pages for posts that were unpublished or renamed in the sheet.
  // Only touches folders this script generated (identified by the marker).
  for (const entry of fs.readdirSync(OUTPUT_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory() || slugs.has(entry.name)) continue;
    const file = path.join(OUTPUT_ROOT, entry.name, 'index.html');
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(GENERATED_MARKER)) {
      fs.rmSync(path.join(OUTPUT_ROOT, entry.name), { recursive: true });
      console.log(`Removed stale insights/post/${entry.name}/`);
    }
  }

  fs.writeFileSync(SITEMAP_PATH, buildSitemap(sitemapPosts));
  console.log(`Wrote sitemap.xml (${SITEMAP_STATIC_PAGES.length} pages + ${sitemapPosts.length} posts)`);

  console.log('Done.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
