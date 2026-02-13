const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');

const CACHE_FILE = path.join(__dirname, '..', 'data', 'grants-cache.json');
const FETCH_TIMEOUT_MS = 15000;
const USER_AGENT = 'MentorEDGE-GrantsBot/1.0 (Research resource aggregator)';

const CURATED = [
  { source: 'ICSSR', title: 'Fellowships & Grants', url: 'https://icssr.org/fellowships', description: 'Indian Council of Social Science Research' },
  { source: 'ICMR', title: 'Fellowships & Funding', url: 'https://www.icmr.gov.in/fellowships', description: 'Indian Council of Medical Research' },
  { source: 'DST', title: 'Call for Proposals', url: 'https://www.dst.gov.in/call-for-proposals', description: 'Department of Science and Technology' },
  { source: 'ANRF', title: 'Grants & Fellowships', url: 'https://anrf.in/', description: 'Research grants portal' },
  { source: 'SBT', title: 'Research & Grants', url: 'https://www.sbckerala.com/', description: 'State biodiversity / research' },
];

/** Static list of known current grants (actual grant titles + links). Shown even when scraping fails. */
const STATIC_GRANTS = [
  { source: 'DST', title: 'India Science and Research Fellowship (ISRF) 2025-26', url: 'https://www.dst.gov.in/callforproposals/call-proposal-india-science-and-research-fellowship-isrf-2025-26', description: 'Call for proposals · DST', deadline: '31/03/2026' },
  { source: 'ICSSR', title: 'Doctoral Fellowship', url: 'https://icssr.org/doctoral-fellowship', description: 'ICSSR Doctoral Fellowship for social science researchers' },
  { source: 'ICSSR', title: 'National / Senior / Post-Doc Fellowships', url: 'https://icssr.org/fellowships', description: 'Fellowships and grants – ICSSR' },
  { source: 'ICMR', title: 'Fellowships (SRF, RA, Post-Doc)', url: 'https://www.icmr.gov.in/fellowships', description: 'ICMR fellowship programmes' },
  { source: 'ICMR', title: 'International Fellowship Programme', url: 'https://www.icmr.gov.in/icmr-international-fellowship-programme-for-indian-biomedical-scientists', description: 'For Indian biomedical scientists' },
  { source: 'DST', title: 'All calls for proposals', url: 'https://www.dst.gov.in/call-for-proposals', description: 'Browse all DST calls' },
];

let memoryCache = { grants: [], lastUpdated: null };

function ensureDataDir() {
  const dir = path.dirname(CACHE_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function loadCacheFromFile() {
  try {
    ensureDataDir();
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (data.grants && Array.isArray(data.grants)) {
        memoryCache = { grants: data.grants, lastUpdated: data.lastUpdated || null };
        return;
      }
    }
  } catch (e) {
    console.warn('Grants cache load failed:', e.message);
  }
  memoryCache = { grants: [], lastUpdated: null };
}

function saveCacheToFile(grants, lastUpdated) {
  try {
    ensureDataDir();
    fs.writeFileSync(CACHE_FILE, JSON.stringify({ grants, lastUpdated }, null, 2), 'utf8');
  } catch (e) {
    console.warn('Grants cache save failed:', e.message);
  }
}

async function fetchHtml(url) {
  if (typeof globalThis.fetch !== 'function') {
    return null;
  }
  const controller = new globalThis.AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await globalThis.fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
      redirect: 'follow',
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    clearTimeout(timeout);
    return null;
  }
}

function scrapeDst(html, baseUrl) {
  const $ = cheerio.load(html);
  const byUrl = new Map();
  function add(title, href) {
    if (!href || !title || title.length < 5) return;
    const url = href.startsWith('http') ? href : new URL(href, baseUrl).href;
    if (url.includes('archive') || /archive/i.test(title)) return;
    byUrl.set(url, title.slice(0, 200));
  }
  $('a[href*="callforproposals"], a[href*="call-for-proposals"]').each((_, el) => {
    add($(el).text().trim(), $(el).attr('href'));
  });
  $('table tr').each((_, row) => {
    const $row = $(row);
    const $link = $row.find('a[href*="callforproposals"], a[href*="call-for-proposals"]').first();
    add($link.text().trim() || $row.find('td').first().text().trim(), $link.attr('href'));
  });
  return Array.from(byUrl.entries()).map(([url, title]) => ({ title, url }));
}

function scrapeIcmr(html, baseUrl) {
  const $ = cheerio.load(html);
  const items = [];
  $('a[href*="fellowship"], a[href*="icmr.gov"], main a, .content a, #main a').each((_, el) => {
    const href = $(el).attr('href');
    let text = $(el).text().trim();
    if (!href || !text || text.length < 10) return;
    const url = href.startsWith('http') ? href : new URL(href, baseUrl).href;
    if (!url.includes('icmr')) return;
    if (/^(click|here|more|read|link|pdf|download)$/i.test(text)) return;
    items.push({ title: text.slice(0, 200), url });
  });
  return items;
}

function scrapeGeneric(html, baseUrl, keywords) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    const text = $(el).text().trim();
    if (!href || !text || text.length < 8) return;
    const lower = (href + ' ' + text).toLowerCase();
    const hasKeyword = keywords.some((k) => lower.includes(k));
    if (!hasKeyword) return;
    const url = href.startsWith('http') ? href : new URL(href, baseUrl).href;
    if (seen.has(url)) return;
    seen.add(url);
    items.push({ title: text.slice(0, 200), url });
  });
  return items;
}

async function scrapeSource(source, url, description) {
  const html = await fetchHtml(url);
  const fallback = [{ title: source === 'DST' ? 'Call for Proposals' : `${source} – Grants & Fellowships`, url, description }];

  if (!html) return fallback;

  let list = [];
  if (url.includes('dst.gov')) {
    list = scrapeDst(html, url);
  } else if (url.includes('icmr')) {
    list = scrapeIcmr(html, url);
  } else {
    list = scrapeGeneric(html, url, ['grant', 'fellowship', 'scheme', 'call', 'proposal', 'research', 'funding']);
  }

  const normalized = list
    .slice(0, 15)
    .map((item) => ({
      source,
      title: item.title || 'Grant / Fellowship',
      url: item.url,
      description: description || null,
      deadline: item.deadline || null,
    }));

  if (normalized.length === 0) return fallback;
  return normalized;
}

async function runScrape() {
  const scrapedUrls = new Set();
  const all = [];
  const lastUpdated = new Date().toISOString();

  for (const cur of CURATED) {
    try {
      const items = await scrapeSource(cur.source, cur.url, cur.description);
      items.forEach((item, idx) => {
        const url = item.url;
        if (scrapedUrls.has(url)) return;
        scrapedUrls.add(url);
        all.push({
          id: `${cur.source.toLowerCase()}-${idx}-${url}`.replace(/[^a-z0-9-]/gi, '-').slice(0, 80),
          source: cur.source,
          title: item.title,
          url,
          description: item.description || cur.description || null,
          deadline: item.deadline || null,
        });
      });
    } catch (e) {
      console.warn(`Grants scrape ${cur.source} failed:`, e.message);
    }
  }

  // Merge static grant entries so we always show actual grants, not only portal links
  const seen = new Set(all.map((g) => g.url));
  STATIC_GRANTS.forEach((g, idx) => {
    if (seen.has(g.url)) return;
    seen.add(g.url);
    all.push({
      id: `static-${g.source.toLowerCase()}-${idx}`,
      source: g.source,
      title: g.title,
      url: g.url,
      description: g.description || null,
      deadline: g.deadline || null,
    });
  });

  // If no scraped/static items per source, add portal fallback
  const bySource = new Set(all.map((g) => g.source));
  CURATED.forEach((cur) => {
    if (bySource.has(cur.source)) return;
    all.push({
      id: `curated-${cur.source}`,
      source: cur.source,
      title: cur.title,
      url: cur.url,
      description: cur.description || null,
      deadline: null,
    });
  });

  memoryCache = { grants: all, lastUpdated };
  saveCacheToFile(all, lastUpdated);
  return { grants: all, lastUpdated };
}

function getCached() {
  const byUrl = new Map();
  const list = [];

  // Prefer static grant-level entries first so UI shows actual grants (titles, deadlines), not only portal links
  STATIC_GRANTS.forEach((g, idx) => {
    if (byUrl.has(g.url)) return;
    byUrl.set(g.url, true);
    list.push({
      id: `static-${g.source.toLowerCase()}-${idx}`,
      source: g.source,
      title: g.title,
      url: g.url,
      description: g.description || null,
      deadline: g.deadline || null,
    });
  });

  // Then add any cached entries (scraped or old) that are not already in static
  memoryCache.grants.forEach((g) => {
    if (byUrl.has(g.url)) return;
    byUrl.set(g.url, true);
    list.push({ id: g.id, source: g.source, title: g.title, url: g.url, description: g.description || null, deadline: g.deadline || null });
  });

  return { grants: list, lastUpdated: memoryCache.lastUpdated };
}

function init() {
  loadCacheFromFile();
  if (memoryCache.grants.length === 0) {
    runScrape().catch((e) => console.warn('Initial grants scrape failed:', e.message));
  }
}

module.exports = {
  runScrape,
  getCached,
  loadCacheFromFile,
  init,
};
