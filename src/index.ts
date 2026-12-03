#!/usr/bin/env node
/**
 * web-extract — extract data from the browser into JSON.
 *
 *   npm run build
 *   node dist/index.js "cat"             -> Google results for "cat" as JSON
 *   node dist/index.js "cat" --num 20    -> ask Google for ~20 results
 *
 * Prints a single JSON object on stdout. Uses a real (headless) browser
 * because Google renders results client-side.
 */
import { chromium, type BrowserContext } from 'playwright';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import SELECTORS_DATA from './selectors.json' with { type: 'json' };

export interface PageImage {
  /** resolved absolute src (may be a data: URI) */
  src: string;
  alt: string | null;
  title: string | null;
  width: string | null;
  height: string | null;
  /** href of the nearest enclosing <a>, if any (raw; may be a Google /goto wrapper) */
  link: string | null;
  /** source-site domain, no leading www. (falls back to the page's own domain) */
  domain: string | null;
}

/** image shown for a specific search result; link/domain point back at the result */
export type ResultImage = PageImage & { link: string | null; domain: string | null };

export interface SearchResult {
  /** 1-based position among extracted organic results */
  position: number;
  title: string;
  /** real target URL — resolved from Google's /goto redirect when possible; null if it couldn't be resolved. */
  url: string | null;
  /** raw href as Google rendered it (may be a Google /goto or /url wrapper) */
  sourceUrl: string;
  /** hostname without leading www. */
  domain: string;
  /** result description/snippet shown under the title, if any */
  snippet: string | null;
  /** the URL string Google displays under the title, if any */
  displayedUrl: string | null;
  /** site name Google shows (e.g. "Wikipedia"), if any */
  siteName: string | null;
  /** thumbnail images shown for this result (favicons excluded) */
  images: ResultImage[];
  /** highlighted query terms inside the snippet (snippet_highlighted_words) */
  snippetHighlightedWords: string[];
}

export interface PageMetadata {
  title: string;
  url: string;
  description: string | null;
  canonical: string | null;
  /** full visible text of the rendered page */
  text: string;
  /** every <meta name|property|itemprop -> content> on the page */
  meta: Record<string, string>;
  /** raw JSON-LD blocks found in the page */
  jsonLd: unknown[];
  /** every <img> shown on the page */
  images: PageImage[];
}

export interface MapResult {
  /** 1-based position in the results list */
  position: number;
  name: string;
  /** Google Maps URL for the place */
  url: string;
  /** numeric place ID pair (e.g. 0x3bae...:0x65bf...) from the URL, if present */
  featureId: string | null;
  /** Google Place ID (ChIJ...), if present */
  placeId: string | null;
  /** Google's data CID (feature id 2nd half, decimal), if present */
  dataCid: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  reviewsCount: number | null;
  category: string | null;
  address: string | null;
}

export interface MapsExtraction {
  query: string;
  searchUrl: string;
  fetchedAt: string;
  results: MapResult[];
}

export interface SearchExtraction {
  query: string;
  searchUrl: string;
  fetchedAt: string;
  page: PageMetadata;
  results: SearchResult[];
  /** provider that produced this (neutral name) */
  provider?: string;
  /** whether this came from cache */
  cached?: boolean;
  /** non-fatal issues encountered */
  errors?: ProviderError[];
}

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const GOOGLE_ARGS = ['--disable-blink-features=AutomationControlled', '--no-sandbox'];

// persistent profile dir: cookies carry over between runs (looks less like a fresh bot each time)
const PROFILE_DIR = process.env.WEB_EXTRACT_PROFILE ?? join(process.cwd(), '.web-extract-profile');

async function launchContext(): Promise<BrowserContext> {
  const opts = {
    userAgent: UA,
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    args: GOOGLE_ARGS,
  };
  try {
    mkdirSync(PROFILE_DIR, { recursive: true });
  } catch {
    /* ignore */
  }
  // Prefer system Chrome + a persistent profile; fall back to bundled Chromium.
  try {
    return await chromium.launchPersistentContext(PROFILE_DIR, { channel: 'chrome', ...opts });
  } catch {
    return await chromium.launchPersistentContext(PROFILE_DIR, opts);
  }
}

const CONSENT_COOKIES = [
  { name: 'CONSENT', value: 'YES+1', domain: '.google.com', path: '/' },
  { name: 'SOCS', value: 'CAI', domain: '.google.com', path: '/' },
];

/** What we harvest per result in-page; URL resolution/filtering happens in Node. */
interface RawResult {
  title: string;
  url: string;
  snippet: string | null;
  displayedUrl: string | null;
  siteName: string | null;
  citeText: string | null;
  directUrl: string | null;
  images: RawImage[];
  highlightedWords: string[];
}

interface RawImage {
  src: string;
  alt: string | null;
  title: string | null;
  width: string | null;
  height: string | null;
}

export interface SelectorSet {
  resultsRoot: string[];
  resultLink: string;
  title: string;
  card: string[];
  snippet: string[];
  snippetEmphasis: string[];
  cite: string;
  displayedLink: string[];
  siteName: string[];
  faviconClass: string;
  directUrlAttrs: string[];
  meta: string;
  jsonLd: string;
  canonical: string;
  image: string;
}

export const SELECTORS: SelectorSet = SELECTORS_DATA as SelectorSet;

/** Runs inside the browser. Keep self-contained (no outer references). `sel` overrides selector data. */
export function extractInPage(sel?: Partial<SelectorSet>) {
  const results: RawResult[] = [];
  // in-browser defaults (this fn is serialized; can't read outer SELECTORS)
  const S: SelectorSet = {
    resultsRoot: ['#rso', '#search'],
    resultLink: 'a[href]',
    title: 'h3',
    card: ['div[data-hveid]', 'div.g', '[jscontroller]', 'article'],
    snippet: ['.VwiC3b', '.IsZvec', '[data-sncf]', '[data-content-feature="1"]', '.hgKElc', 'div[role="text"]'],
    snippetEmphasis: ['em', 'b', 'strong'],
    cite: 'cite',
    displayedLink: ['cite', '[role="text"] .VuuXrf', '.qLRx3b', '.tjvcx'],
    siteName: ['.VuuXrf', '.qLRx3b'],
    faviconClass: 'XNo5Ab',
    directUrlAttrs: ['data-curl', 'data-surl'],
    meta: 'meta',
    jsonLd: 'script[type="application/ld+json"]',
    canonical: 'link[rel="canonical"]',
    image: 'img',
    ...(sel ?? {}),
  };

  const cleanUrl = (href: string): string | null => {
    try {
      let u = new URL(href, location.href);
      // legacy Google redirect wrapper: /url?q=TARGET&sa=...
      if (u.hostname.endsWith('google.com') && (u.pathname === '/url' || u.pathname === '/imgres')) {
        const q = u.searchParams.get('q') ?? u.searchParams.get('url') ?? u.searchParams.get('imgurl');
        if (q) u = new URL(q, location.href);
      }
      if (!/^https?:$/.test(u.protocol)) return null;
      // skip Google's own UI pages (incl. "People also ask" /search links) & asset hosts
      if (u.hostname === 'consent.google.com') return null;
      if (u.hostname.endsWith('gstatic.com') || u.hostname.endsWith('googleusercontent.com')) return null;
      if (/(^|\.)google\.[a-z.]+$/i.test(u.hostname) && u.pathname.startsWith('/search')) return null;
      u.hash = '';
      return u.href;
    } catch {
      return null;
    }
  };

  const root = S.resultsRoot.map((s) => document.querySelector(s)).find(Boolean) ?? document.body;

  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>(S.resultLink))) {
    const h3 = a.querySelector(S.title);
    if (!h3) continue; // organic results carry a <h3> title
    const title = (h3.textContent ?? '').trim();
    const url = cleanUrl(a.href);
    if (!title || !url) continue;

    const card = a.closest(S.card.join(', ')) ?? a.parentElement;
    const snippetEl = card?.querySelector(S.snippet.join(', '));
    const highlightedWords = snippetEl
      ? Array.from(snippetEl.querySelectorAll(S.snippetEmphasis.join(', '))).map((e) => (e.textContent ?? '').trim()).filter(Boolean)
      : [];
    let snippet = (snippetEl?.textContent ?? '').trim() || null;
    if (!snippet && card) {
      // fallback: card text minus title
      const rest = (card.textContent ?? '').replace(title, '').replace(/\s+/g, ' ').trim();
      snippet = rest || null;
    }

    const displayedEl = card?.querySelector(S.displayedLink.join(', '));
    const displayedUrl = (displayedEl?.textContent ?? '').trim() || null;
    const siteNameEl = card?.querySelector(S.siteName.join(', '));
    const siteName = (siteNameEl?.textContent ?? '').trim() || null;
    const citeText = (card?.querySelector(S.cite)?.textContent ?? '').trim() || null;
    // some rich results (e.g. video) expose the real target directly
    const directUrl =
      S.directUrlAttrs.map((attr) => a.closest(`[${attr}]`)?.getAttribute(attr)).find(Boolean) ?? null;

    // thumbnails shown for this result; skip tiny favicons
    const images = Array.from(card?.querySelectorAll<HTMLImageElement>(S.image) ?? [])
      .filter((im) => !im.classList.contains(S.faviconClass) && im.src && !im.src.startsWith('data:image/gif'))
      .map((im) => ({
        src: im.src,
        alt: im.alt || null,
        title: im.getAttribute('title'),
        width: im.getAttribute('width'),
        height: im.getAttribute('height'),
      }));

    results.push({ title, url, snippet, displayedUrl, siteName, citeText, directUrl, images, highlightedWords });
  }

  const pageDomain = location.hostname.replace(/^www\./, '');
  // Google UI chrome icons / branding on static hosts (NOT encrypted-tbn0.gstatic.com thumbnails)
  const isGoogleAssetIcon = (src: string): boolean => {
    try {
      const u = new URL(src, location.href);
      const h = u.hostname;
      if (h === 'fonts.gstatic.com') return true;
      if (h === 'www.gstatic.com') return true; // googleg + material icons + branding
      if (h.endsWith('gstatic.com') && (u.pathname.startsWith('/images/icons') || u.pathname.startsWith('/images/branding'))) return true;
      return false;
    } catch {
      return false;
    }
  };
  const meta: Record<string, string> = {};
  for (const m of Array.from(document.querySelectorAll(S.meta))) {
    const key = m.getAttribute('name') ?? m.getAttribute('property') ?? m.getAttribute('itemprop');
    const content = m.getAttribute('content');
    if (key && content && !(key in meta)) meta[key] = content;
  }
  const jsonLd: unknown[] = [];
  for (const s of Array.from(document.querySelectorAll(S.jsonLd))) {
    try {
      jsonLd.push(JSON.parse(s.textContent ?? ''));
    } catch {
      /* ignore malformed blocks */
    }
  }

  return {
    results,
    page: {
      title: document.title,
      url: location.href,
      description: meta['description'] ?? meta['og:description'] ?? null,
      canonical: document.querySelector(S.canonical)?.getAttribute('href') ?? null,
      text: (document.body?.innerText ?? '').trim(),
      images: Array.from(document.querySelectorAll<HTMLImageElement>(S.image))
        .filter((im) => im.src && !im.src.startsWith('data:image/gif;base64,R0lGOD') && !im.classList.contains(S.faviconClass))
        .filter((im) => !isGoogleAssetIcon(im.src)) // drop Google UI chrome icons; keep content + encrypted-tbn0 thumbnails
        .map((im) => {
          const a = im.closest('a[href]') as HTMLAnchorElement | null;
          let link: string | null = null;
          let domain: string | null = pageDomain;
          if (a) {
            try {
              const u = new URL(a.href, location.href);
              link = u.href;
              domain = u.hostname.replace(/^www\./, '') || pageDomain;
            } catch {
              /* keep pageDomain */
            }
          }
          return {
            src: im.src,
            alt: im.alt || null,
            title: im.getAttribute('title'),
            width: im.getAttribute('width'),
            height: im.getAttribute('height'),
            link,
            domain,
          };
        }),
      meta,
      jsonLd,
    } satisfies PageMetadata,
  };
}

const GOOGLE_HOST = /(^|\.)google\.[a-z.]+$/i;
const GOOGLE_INTERNAL_PATH =
  /^\/(search|url|goto|imgres|maps|translate|preferences|setprefs|accounts|httpservice|webhp|advanced_search)/;

/** Resolve Google /goto?url=TOKEN (and /url) wrappers to the real target URL. */
async function resolveUrl(url: string, request?: import('playwright').APIRequestContext): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const isGoogleRedirect =
    GOOGLE_HOST.test(u.hostname) && (u.pathname === '/goto' || u.pathname === '/url' || u.pathname === '/imgres');
  if (!isGoogleRedirect) return u.href;

  // some wrappers carry the target inline
  const inline = u.searchParams.get('q') ?? u.searchParams.get('url') ?? u.searchParams.get('imgurl');
  if (inline && /^https?:\/\//.test(inline)) return inline;

  // read the 302 Location. Playwright's request shares the browser's cookies; fall back to plain fetch.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const loc = request
        ? await (async () => {
            const resp = await request.fetch(u.href, { maxRedirects: 0, timeout: 10000 });
            return resp.headers()['location'] ?? null;
          })()
        : await (async () => {
            const resp = await fetch(u.href, {
              redirect: 'manual',
              headers: { 'user-agent': UA },
              signal: AbortSignal.timeout(10000),
            });
            return resp.headers.get('location');
          })();
      if (loc) return new URL(loc, u.href).href;
      // small backoff: Google throttles bursts of /goto hits
      await new Promise((r) => setTimeout(r, 200));
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return null;
}

export function isGoogleInternal(u: URL): boolean {
  if (u.hostname === 'consent.google.com') return true;
  if (u.hostname.endsWith('gstatic.com') || u.hostname.endsWith('googleusercontent.com')) return true;
  return GOOGLE_HOST.test(u.hostname) && GOOGLE_INTERNAL_PATH.test(u.pathname);
}

/** hostname (no leading www.) from any URL-ish string, incl. `<cite>` text like `https://x.com › a`. */
export function domainOfText(text: string | null): string | null {
  if (!text) return null;
  const m = text.match(/(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})(?:[/\s›]|$)/i);
  return m ? m[1].replace(/^www\./, '') : null;
}

/** Resolve redirects, drop Google-internal noise, dedupe, renumber. Never drops a titled result. */
async function toResults(raw: RawResult[], request?: import('playwright').APIRequestContext, resolveUrls = false): Promise<SearchResult[]> {
  const seen = new Set<string>();
  const results: SearchResult[] = [];
  // /goto resolution is OPT-IN and serial to avoid hammering Google (1 request/search otherwise)
  for (const r of raw) {
    const sourceUrl = r.url;
    const citeDomain = domainOfText(r.citeText) ?? domainOfText(r.displayedUrl);
    const resolved = resolveUrls ? await resolveUrl(sourceUrl, request) : null;

    let url: string | null = null;
    let domain = '';
    for (const candidate of [resolved, r.directUrl]) {
      if (!candidate) continue;
      let u: URL;
      try {
        u = new URL(candidate);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(u.protocol)) continue;
      if (isGoogleInternal(u)) continue;
      u.hash = '';
      url = u.href;
      domain = u.hostname.replace(/^www\./, '');
      break;
    }
    // keep Google's own displayed domain when the target URL itself can't be resolved
    if (!domain) domain = citeDomain ?? domainOfText(r.directUrl) ?? '';

    const key = ((url ?? sourceUrl) + '|' + r.title).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      position: results.length + 1,
      title: r.title,
      url,
      sourceUrl,
      domain,
      snippet: r.snippet,
      displayedUrl: r.displayedUrl,
      siteName: r.siteName,
      images: r.images.map((im) => ({ ...im, link: url ?? sourceUrl, domain })),
      snippetHighlightedWords: r.highlightedWords,
    });
  }
  return results;
}

// ---------- standard output format ----------

export interface SearchMetadata {
  status: string;
  engine: string;
  google_url: string;
  created_at: string;
  processed_at: string;
}

export interface SearchParameters {
  engine: string;
  q: string;
  google_domain: string;
  hl: string;
  num?: number;
}

export interface OrganicResult {
  position: number;
  title: string;
  link: string | null;
  redirect_link: string;
  displayed_link: string | null;
  /** source-site domain, no leading www. */
  domain: string;
  site_name: string | null;
  snippet: string | null;
  snippet_highlighted_words: string[];
  thumbnail: string | null;
  images: ResultImage[];
}

export interface ImageResult {
  position: number;
  /** thumbnail URL (Google inlines base64 / encrypted-tbn0) */
  thumbnail: string;
  /** full-resolution image URL if known, else same as thumbnail */
  original: string;
  original_width: string | null;
  original_height: string | null;
  /** page the image comes from */
  link: string | null;
  /** source-site domain */
  source: string | null;
  title: string | null;
  snippet: string | null;
}

export interface SearchResponse {
  /** canonical schema version */
  schema_version: string;
  /** parser version for the producing provider */
  parser_version: string;
  /** producing provider (neutral name) */
  provider: string;
  /** success | partial | error */
  status: string;
  /** fixed-code issues; never silently empty on failure */
  errors: ProviderError[];
  /** served from cache */
  cached: boolean;
  search_metadata: SearchMetadata;
  search_parameters: SearchParameters;
  search_information: { query_displayed: string };
  organic_results: OrganicResult[];
  images_results: ImageResult[];
  /** my extra page-level metadata (not in the base schema; kept for completeness) */
  page?: PageMetadata;
}

export interface Place {
  position: number;
  title: string;
  link: string;
  place_id: string | null;
  data_id: string | null;
  data_cid: string | null;
  rating: number | null;
  reviews: number | null;
  type: string | null;
  address: string | null;
  gps_coordinates: { latitude: number | null; longitude: number | null };
}

export interface MapsResponse {
  search_metadata: SearchMetadata;
  search_parameters: SearchParameters;
  local_results: { places: Place[] };
}

const nowIso = (): string => new Date().toISOString();

/** Render results as Markdown. */
export function toMarkdown(ex: SearchResponse): string {
  const L: string[] = [];
  L.push(`# Google results for "${ex.search_parameters.q}"`, '');
  L.push(`_${ex.organic_results.length} organic results · ${ex.images_results.length} images · ${ex.search_metadata.google_url}_`, '');

  L.push('## Organic results', '');
  for (const r of ex.organic_results) {
    const title = r.title.replace(/[[\]]/g, '');
    const href = r.link ?? r.redirect_link;
    L.push(`${r.position}. **[${title}](${href})** \`${r.domain}\`${r.site_name ? ` — ${r.site_name}` : ''}`);
    if (r.displayed_link && r.displayed_link !== r.domain) L.push(`   ${r.displayed_link}`);
    if (r.snippet) L.push(`   ${r.snippet}`);
    if (r.snippet_highlighted_words.length) L.push(`   _highlighted: ${r.snippet_highlighted_words.join(', ')}_`);
    if (r.thumbnail && !r.thumbnail.startsWith('data:')) L.push(`   ![thumbnail](${r.thumbnail})`);
    L.push('');
  }

  if (ex.images_results.length) {
    L.push('## Images', '');
    for (const im of ex.images_results) {
      const alt = (im.title ?? '').replace(/[[\]]/g, '');
      if (im.thumbnail.startsWith('data:')) continue; // skip inlined base64 in Markdown
      L.push(`- ![${alt}](${im.thumbnail})${im.link ? ` — [source](${im.link})` : ''}${im.source ? ` \`${im.source}\`` : ''}`);
    }
    L.push('');
  }

  if (ex.page?.meta && Object.keys(ex.page.meta).length) {
    L.push('## Page metadata', '');
    for (const [k, v] of Object.entries(ex.page.meta)) L.push(`- **${k}**: ${v}`);
    L.push('');
  }
  return L.join('\n');
}

/** Render maps output as Markdown. */
export function toMarkdownMaps(ex: MapsResponse): string {
  const L: string[] = [`# Google Maps results for "${ex.search_parameters.q}"`, ''];
  for (const p of ex.local_results.places) {
    L.push(`${p.position}. **[${p.title}](${p.link})**${p.type ? ` — ${p.type}` : ''}`);
    if (p.address) L.push(`   ${p.address}`);
    const bits: string[] = [];
    if (p.rating != null) bits.push(`★ ${p.rating}`);
    if (p.reviews != null) bits.push(`${p.reviews} reviews`);
    if (p.gps_coordinates.latitude != null) bits.push(`${p.gps_coordinates.latitude}, ${p.gps_coordinates.longitude}`);
    if (p.place_id) bits.push(`place_id: \`${p.place_id}\``);
    if (bits.length) L.push(`   ${bits.join(' · ')}`);
    L.push('');
  }
  return L.join('\n');
}

/** Reformat my Google search extraction into the standard schema. */
export function formatSearch(ex: SearchExtraction, num = 10): SearchResponse {
  const organic_results: OrganicResult[] = ex.results.map((r) => ({
    position: r.position,
    title: r.title,
    link: r.url,
    redirect_link: r.sourceUrl,
    displayed_link: r.displayedUrl ?? r.domain,
    domain: r.domain,
    site_name: r.siteName,
    snippet: r.snippet,
    snippet_highlighted_words: r.snippetHighlightedWords,
    thumbnail: r.images[0]?.src ?? null,
    images: r.images,
  }));

  const images_results: ImageResult[] = ex.page.images.map((im, i) => ({
    position: i + 1,
    thumbnail: im.src,
    original: im.src,
    original_width: im.width,
    original_height: im.height,
    link: im.link,
    source: im.domain,
    title: im.title ?? im.alt,
    snippet: im.alt,
  }));

  const at = nowIso();
  return {
    schema_version: SCHEMA_VERSION,
    parser_version: PARSER_VERSION,
    provider: ex.provider ?? 'unknown',
    status: organic_results.length > 0 ? 'success' : 'partial',
    errors: ex.errors ?? [],
    cached: ex.cached ?? false,
    search_metadata: {
      status: organic_results.length > 0 ? 'Success' : 'Partial',
      engine: ex.provider ?? 'google',
      google_url: ex.searchUrl,
      created_at: ex.fetchedAt,
      processed_at: at,
    },
    search_parameters: { engine: ex.provider ?? 'google', q: ex.query, google_domain: 'google.com', hl: 'en', num },
    search_information: { query_displayed: ex.query },
    organic_results,
    images_results,
    page: ex.page,
  };
}

/** Reformat my Google Maps extraction into the local_results schema. */
export function formatMaps(ex: MapsExtraction): MapsResponse {
  const places: Place[] = ex.results.map((m) => ({
    position: m.position,
    title: m.name,
    link: m.url,
    place_id: m.placeId,
    data_id: m.featureId,
    data_cid: m.dataCid,
    rating: m.rating,
    reviews: m.reviewsCount,
    type: m.category,
    address: m.address,
    gps_coordinates: { latitude: m.latitude, longitude: m.longitude },
  }));
  const at = nowIso();
  return {
    search_metadata: { status: 'Success', engine: 'google_maps', google_url: ex.searchUrl, created_at: ex.fetchedAt, processed_at: at },
    search_parameters: { engine: 'google_maps', q: ex.query, google_domain: 'google.com', hl: 'en' },
    local_results: { places },
  };
}

// ---------- SQLite cache + rate limiting + CAPTCHA pause ----------

const CACHE_PATH = process.env.WEB_EXTRACT_CACHE ?? join(process.cwd(), '.web-extract-cache.sqlite');
const MIN_GAP_MS = Number(process.env.WEB_EXTRACT_MIN_GAP_MS ?? 2000); // min ms between searches
const MAX_GAP_MS = Number(process.env.WEB_EXTRACT_MAX_GAP_MS ?? 5000); // random extra up to this
const CAPTCHA_PAUSE_MS = Number(process.env.WEB_EXTRACT_CAPTCHA_PAUSE_MS ?? 60_000); // long pause after CAPTCHA

export class CaptchaError extends Error {}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const rand = (a: number, b: number): number => a + Math.floor(Math.random() * (b - a + 1));

class Cache {
  private db: DatabaseSync;
  constructor(path: string) {
    try {
      mkdirSync(dirname(path), { recursive: true });
    } catch {
      /* ignore */
    }
    this.db = new DatabaseSync(path);
    this.db.exec('CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, json TEXT NOT NULL, created_at TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }
  get<T>(key: string): T | null {
    const row = this.db.prepare('SELECT json FROM cache WHERE key = ?').get(key) as { json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.json) as T;
    } catch {
      return null;
    }
  }
  set(key: string, value: unknown): void {
    this.db
      .prepare('INSERT OR REPLACE INTO cache (key, json, created_at) VALUES (?, ?, ?)')
      .run(key, JSON.stringify(value), new Date().toISOString());
  }
  getState(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM state WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }
  setState(key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)').run(key, value);
  }
}

let cache: Cache | null = null;
function getCache(): Cache {
  if (!cache) cache = new Cache(CACHE_PATH);
  return cache;
}

/** random multi-second spacing between searches, tracked across runs. */
async function throttle(): Promise<void> {
  const c = getCache();
  const last = Number(c.getState('lastSearchAt') ?? 0);
  const gap = rand(MIN_GAP_MS, MIN_GAP_MS + MAX_GAP_MS);
  const wait = last + gap - Date.now();
  if (wait > 0) await sleep(wait);
  c.setState('lastSearchAt', String(Date.now()));
}

function captchaPausedUntil(): number {
  return Number(getCache().getState('captchaPausedUntil') ?? 0);
}
function markCaptcha(): void {
  getCache().setState('captchaPausedUntil', String(Date.now() + CAPTCHA_PAUSE_MS));
}

async function assertNotBlocked(page: import('playwright').Page): Promise<void> {
  const captcha = await page.locator('#captcha-form, .g-recaptcha').count().catch(() => 0);
  if (page.url().includes('/sorry/') || page.url().includes('consent.google.com') || captcha) {
    markCaptcha(); // long pause after any CAPTCHA; do NOT retry straight away
    throw new CaptchaError(`Google blocked the request (${page.url()}).`);
  }
}

/** Runs inside the browser on Google Maps. Keep self-contained. */
export function extractMapsInPage() {
  const out: {
    name: string;
    url: string;
    featureId: string | null;
    placeId: string | null;
    dataCid: string | null;
    latitude: number | null;
    longitude: number | null;
    rating: number | null;
    reviewsCount: number | null;
    category: string | null;
    address: string | null;
  }[] = [];
  const num = (re: RegExp, s: string): number | null => {
    const m = s.match(re);
    return m ? Number(m[1]) : null;
  };

  for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a.hfpxzc[href*="/maps/place"], a[href*="/maps/place"]'))) {
    const url = a.href;
    const article = a.closest('div[role="article"]') ?? a.parentElement;
    const name = (a.getAttribute('aria-label') ?? article?.querySelector('.qBF1Pd')?.textContent ?? '').trim();
    if (!name) continue;

    const pid16 = url.match(/!16s([^!?&]+)/)?.[1];
    const pid19 = url.match(/!19s([^!?&]+)/)?.[1];
    let placeId: string | null = null;
    try {
      placeId = decodeURIComponent(pid19 ?? pid16 ?? '') || null; // ChIJ... preferred
    } catch {
      placeId = pid19 ?? pid16 ?? null;
    }

    const ratingText = article?.querySelector('.MW4etd')?.textContent?.trim() ?? '';
    const reviewsText = article?.querySelector('.UY7F9')?.textContent?.trim() ?? '';
    const rating = ratingText ? Number(ratingText) : null;
    const reviewsCount = reviewsText ? Number(reviewsText.replace(/[^0-9]/g, '')) || null : null;

    let category: string | null = null;
    let address: string | null = null;
    for (const w of Array.from(article?.querySelectorAll('.W4Efsd') ?? [])) {
      const txt = (w.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      if (txt.includes('·')) {
        const parts = txt.split('·').map((x) => x.trim());
        // first "x · y" pair is category · address; later pairs (e.g. Open · Closes 12 AM) don't overwrite
        if (!address) {
          category = parts[0] || category;
          // strip hours status ("Open"/"Closed") that textContent glues onto the address
          address = (parts[1] || '').replace(/\s*(Open|Closed|Closes\b.*)$/i, '').trim() || address;
        }
      } else if (!category && txt.length < 80 && !/^\d/.test(txt)) {
        category = txt;
      }
    }

    out.push({
      name,
      url,
      featureId: url.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i)?.[1] ?? null,
      placeId,
      dataCid: (() => {
        const cid = url.match(/!1s0x[0-9a-f]+:(0x[0-9a-f]+)/i)?.[1];
        try {
          return cid ? BigInt(cid).toString(10) : null;
        } catch {
          return null;
        }
      })(),
      latitude: num(/!3d(-?\d+\.?\d*)/, url),
      longitude: num(/!4d(-?\d+\.?\d*)/, url),
      rating: rating != null && !Number.isNaN(rating) ? rating : null,
      reviewsCount,
      category,
      address,
    });
  }
  return out;
}

/** Scrape Google Maps "map section" search results. */
export async function searchGoogleMaps(query: string, opts: { noCache?: boolean } = {}): Promise<MapsExtraction> {
  const key = `maps|${query.trim().toLowerCase()}`;
  const c = getCache();
  if (!opts.noCache) {
    const hit = c.get<MapsExtraction>(key);
    if (hit) return hit;
  }

  const searchUrl = `https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=en`;
  await throttle();
  const context = await launchContext();
  try {
    await context.addCookies(CONSENT_COOKIES).catch(() => {});
    const page = await context.newPage();
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }); // one request
    await page.waitForSelector('a.hfpxzc, div[role="article"]', { timeout: 15000 }).catch(() => {});
    await assertNotBlocked(page);

    const raw = await page.evaluate(extractMapsInPage);
    const seen = new Set<string>();
    const results: MapResult[] = [];
    for (const r of raw) {
      const key = r.url.split('?')[0];
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ position: results.length + 1, ...r });
    }
    const ex: MapsExtraction = { query, searchUrl, fetchedAt: new Date().toISOString(), results };
    if (!opts.noCache) c.set(key, ex);
    return ex;
  } finally {
    await context.close();
  }
}

/** Single Google request; extract + filter. One `page.goto`, no /goto unless `resolveUrls`. */
async function scrapeGoogle(query: string, num: number, resolveUrls: boolean): Promise<SearchExtraction> {
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=en&num=${num}`;
  await throttle(); // random multi-second spacing between searches
  const context = await launchContext();
  try {
    await context.addCookies(CONSENT_COOKIES).catch(() => {});
    const page = await context.newPage();
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }); // the one request

    await assertNotBlocked(page); // on CAPTCHA: mark long pause + throw (no retry)

    // results render client-side; waiting doesn't cost a request
    await page.waitForSelector('#search', { timeout: 15000 }).catch(() => {});
    await page.waitForSelector('#rso a h3', { timeout: 15000 }).catch(() => {});

    const { results: raw, page: pageMeta } = await page.evaluate(extractInPage, SELECTORS);
    const results = await toResults(raw, context.request, resolveUrls);
    return { query, searchUrl, fetchedAt: new Date().toISOString(), page: pageMeta, results };
  } finally {
    await context.close();
  }
}

/** SearXNG metasearch fallback (queries Bing/DuckDuckGo/Mojeek/... itself). SEARXNG_URL, default localhost. */
async function searchViaSearxng(query: string, num: number): Promise<SearchExtraction> {
  const base = (process.env.SEARXNG_URL ?? 'http://localhost:8080').replace(/\/$/, '');
  const searchUrl = `${base}/search?q=${encodeURIComponent(query)}&format=json&categories=general`;
  const resp = await fetch(searchUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!resp.ok) throw new Error(`SearXNG responded ${resp.status}`);
  const data = (await resp.json()) as { results?: SearxngResult[] };
  const results: SearchResult[] = (data.results ?? []).slice(0, num).map((r, i) => {
    const url = r.url ?? '';
    let domain = '';
    try {
      domain = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      /* ignore */
    }
    return {
      position: i + 1,
      title: (r.title ?? '').trim(),
      url: url || null,
      sourceUrl: url,
      domain,
      snippet: r.content?.trim() || null,
      displayedUrl: domain || null,
      siteName: r.engine ?? null,
      images: [],
      snippetHighlightedWords: [],
    };
  });
  return {
    query,
    searchUrl,
    fetchedAt: new Date().toISOString(),
    page: { title: `${query} - SearXNG`, url: searchUrl, description: null, canonical: null, text: '', meta: {}, jsonLd: [], images: [] },
    results,
  };
}

interface SearxngResult {
  url?: string;
  title?: string;
  content?: string;
  engine?: string;
  thumbnail?: string;
  img_src?: string;
}

/** Pure parser: saved/rendered HTML in -> canonical extraction out. NO network. */
export async function parseGoogleSerp(
  html: string,
  baseUrl = 'https://www.google.com/search',
): Promise<{ results: SearchResult[]; page: PageMetadata }> {
  // a throwaway in-memory browser just to build a DOM; every request is fulfilled offline
  const b = await chromium
    .launch({ channel: 'chrome', args: GOOGLE_ARGS })
    .catch(() => chromium.launch({ args: GOOGLE_ARGS }));
  try {
    const page = await b.newPage();
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto(baseUrl);
    const raw = await page.evaluate(extractInPage, SELECTORS);
    const results = await toResults(raw.results, undefined, false);
    return { results, page: raw.page };
  } finally {
    await b.close();
  }
}

/** Bring-your-own-fetch: parse HTML you already obtained (e.g. from your own proxy infra). */
export async function extractFromHtml(
  html: string,
  baseUrl = 'https://www.google.com/search',
  query = '',
): Promise<SearchExtraction> {
  const { results, page } = await parseGoogleSerp(html, baseUrl);
  return {
    query,
    searchUrl: baseUrl,
    fetchedAt: new Date().toISOString(),
    page,
    results,
    provider: 'byo-html',
    cached: false,
  };
}

// ---------- vendor-neutral provider layer ----------

export type ErrorCode = 'BLOCKED' | 'CAPTCHA' | 'PARSE_DRIFT' | 'TIMEOUT' | 'QUOTA' | 'UNKNOWN';

export class ProviderError extends Error {
  code: ErrorCode;
  provider: string;
  constructor(code: ErrorCode, provider: string, message: string) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.provider = provider;
  }
  toJSON(): { name: string; message: string; code: ErrorCode; provider: string } {
    return { name: this.name, message: this.message, code: this.code, provider: this.provider };
  }
}

export interface SearchProvider {
  /** neutral provider name, e.g. "google-browser", "searxng", "byo-html" */
  name: string;
  /** produce a canonical extraction; throw ProviderError on failure */
  search(query: string, opts: ProviderQuery): Promise<SearchExtraction>;
}

export interface ProviderQuery {
  num: number;
  resolveUrls?: boolean;
  /** raw provider request knobs */
  extra?: Record<string, unknown>;
}

export const SCHEMA_VERSION = '1';
export const PARSER_VERSION = 'google@1';

const providers = new Map<string, SearchProvider>();

export function registerProvider(p: SearchProvider): void {
  providers.set(p.name, p);
}
export function getProvider(name: string): SearchProvider | undefined {
  return providers.get(name);
}
export function listProviders(): string[] {
  return [...providers.keys()];
}

/** per-provider circuit breaker (persisted): paused providers are skipped until `pausedUntil`. */
function providerPaused(name: string): boolean {
  return Number(getCache().getState(`providerPausedUntil:${name}`) ?? 0) > Date.now();
}
function pauseProvider(name: string, ms = CAPTCHA_PAUSE_MS): void {
  getCache().setState(`providerPausedUntil:${name}`, String(Date.now() + ms));
}

export interface SearchOptions {
  /** resolve Google /goto redirects to full target URLs (adds N requests; default OFF) */
  resolveUrls?: boolean;
  /** bypass cache read/write */
  noCache?: boolean;
  /** fall back to SearXNG when Google is blocked (default ON) */
  searxngFallback?: boolean;
}

/** Try providers in order; per-provider circuit breaker; collect errors. */
export async function routedSearch(query: string, num = 10, providerNames: string[], opts: SearchOptions = {}): Promise<SearchExtraction> {
  const errors: ProviderError[] = [];
  for (const name of providerNames) {
    const p = providers.get(name);
    if (!p) {
      errors.push(new ProviderError('UNKNOWN', name, `unknown provider "${name}"`));
      continue;
    }
    if (providerPaused(name)) {
      errors.push(new ProviderError('CAPTCHA', name, `provider "${name}" paused (circuit breaker)`));
      continue;
    }
    try {
      return await p.search(query, { num, resolveUrls: opts.resolveUrls });
    } catch (e) {
      const pe = e instanceof ProviderError ? e : new ProviderError('UNKNOWN', name, e instanceof Error ? e.message : String(e));
      if (pe.code === 'CAPTCHA' || pe.code === 'BLOCKED') pauseProvider(name);
      errors.push(pe);
    }
  }
  const last = errors[errors.length - 1];
  throw last ?? new ProviderError('UNKNOWN', providerNames[0] ?? 'none', 'no provider available');
}

export async function searchGoogle(query: string, num = 10, opts: SearchOptions = {}): Promise<SearchExtraction> {
  const searxngFallback = opts.searxngFallback ?? true;
  const key = `google|${query.trim().toLowerCase()}|${num}|${opts.resolveUrls ? 1 : 0}`;
  const c = getCache();

  // cached results never go to a provider again
  if (!opts.noCache) {
    const hit = c.get<SearchExtraction>(key);
    if (hit) return { ...hit, cached: true };
  }

  const names = searxngFallback ? ['google-browser', 'searxng'] : ['google-browser'];
  const ex = await routedSearch(query, num, names, opts);
  const out: SearchExtraction = { ...ex, cached: false };
  if (!opts.noCache) c.set(key, out);
  return out;
}

// ---------- registered providers (neutral names; no named-vendor scraping plugins) ----------

const googleBrowserProvider: SearchProvider = {
  name: 'google-browser',
  async search(query, opts) {
    try {
      const ex = await scrapeGoogle(query, opts.num, opts.resolveUrls ?? false);
      return { ...ex, provider: 'google-browser' };
    } catch (e) {
      if (e instanceof CaptchaError) throw new ProviderError('CAPTCHA', 'google-browser', e.message);
      const msg = e instanceof Error ? e.message : String(e);
      const code: ErrorCode = /timeout|timed out/i.test(msg) ? 'TIMEOUT' : 'BLOCKED';
      throw new ProviderError(code, 'google-browser', msg);
    }
  },
};

const searxngProvider: SearchProvider = {
  name: 'searxng',
  async search(query, opts) {
    try {
      const ex = await searchViaSearxng(query, opts.num);
      return { ...ex, provider: 'searxng' };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const code: ErrorCode = /timeout|timed out/i.test(msg) ? 'TIMEOUT' : 'BLOCKED';
      throw new ProviderError(code, 'searxng', msg);
    }
  },
};

registerProvider(googleBrowserProvider);
registerProvider(searxngProvider);

function parseArgs(argv: string[]): { query: string; num: number; maps: boolean } {
  const numIdx = argv.indexOf('--num');
  let num = 10;
  let args = argv;
  const maps = args.includes('--maps');
  // --searxng-url X sets the SearXNG base URL
  const sx = argv.indexOf('--searxng-url');
  if (sx !== -1 && argv[sx + 1]) {
    process.env.SEARXNG_URL = argv[sx + 1];
    args = [...args.slice(0, sx), ...args.slice(sx + 2)];
  }
  // strip known flags before joining the query
  args = args.filter(
    (a) =>
      a !== '--maps' &&
      a !== '--md' &&
      a !== '--markdown' &&
      a !== '--resolve-urls' &&
      a !== '--no-cache' &&
      a !== '--no-searxng' &&
      a !== '--searxng-url',
  );
  if (numIdx !== -1) {
    num = Number(argv[numIdx + 1]) || 10;
    const ni = args.indexOf('--num');
    args = [...args.slice(0, ni), ...args.slice(ni + 2)];
  }
  const query = args.join(' ').trim();
  if (!query) {
    console.error('usage: web-extract <query> [--num N] [--maps] [--md] [--resolve-urls] [--no-cache] [--no-searxng]');
    process.exit(2);
  }
  return { query, num, maps };
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (isMain) {
  const { query, num, maps } = parseArgs(process.argv.slice(2));
  const argv = process.argv;
  const md = argv.includes('--md') || argv.includes('--markdown');
  const noCache = argv.includes('--no-cache');
  try {
    if (maps) {
      const m = formatMaps(await searchGoogleMaps(query, { noCache }));
      process.stdout.write((md ? toMarkdownMaps(m) : JSON.stringify(m, null, 2)) + '\n');
    } else {
      const ex = formatSearch(
        await searchGoogle(query, num, {
          resolveUrls: argv.includes('--resolve-urls'),
          noCache,
          searxngFallback: !argv.includes('--no-searxng'),
        }),
        num,
      );
      process.stdout.write((md ? toMarkdown(ex) : JSON.stringify(ex, null, 2)) + '\n');
    }
  } catch (err) {
    const e =
      err instanceof ProviderError
        ? err
        : new ProviderError('UNKNOWN', 'cli', err instanceof Error ? err.message : String(err));
    const out = {
      schema_version: SCHEMA_VERSION,
      status: 'error',
      errors: [e.toJSON()],
      ...(e.code === 'CAPTCHA' || e.code === 'BLOCKED' ? { blocked: true } : {}),
    };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    console.error(`error [${e.code}]: ${e.message}`);
    process.exit(1);
  }
}
