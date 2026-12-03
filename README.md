# web-Extract

**One schema for search results. Plug in any provider.** Vendor-neutral layer: official APIs, SearXNG, your own browser fleet, or *bring your own fetch/HTML* — one integration, no lock-in. Core contains **no scraping**; scraping providers are optional. **No named third-party product is referenced.**


Extract data shown in the browser into JSON. TypeScript + Playwright (headless Chrome).

Google renders results client-side, so this drives a real browser, then harvests
everything shown: per-result **domain, title, snippet, displayed URL, site name**,
plus page-level **metadata** (meta tags, JSON-LD, full text).

## Use

```bash
npm install
npx playwright install chromium   # only if no system Chrome; system Chrome is preferred
npm run build

node dist/index.js "cat"               # -> JSON
node dist/index.js "cat" --num 20      # ask Google for ~20 results
node dist/index.js "cat" --md          # -> Markdown instead of JSON (alias --markdown)
node dist/index.js coffee --maps --md  # Maps section as Markdown
node dist/index.js "cat" --resolve-urls  # resolve Google /goto -> full URL (adds N requests; off by default)
node dist/index.js "cat" --no-cache      # bypass cache
node dist/index.js "cat" --no-searxng    # don't fall back to SearXNG
npm start --silent -- "cat"            # builds + runs; --silent keeps stdout pure JSON
```

`npm test` (typecheck + checks + **offline parser tests on saved HTML**) · `npm run typecheck`

**Google Maps section:** `node dist/index.js coffee --maps` → `local_results`
`{ places: [ { position, title, link, place_id, data_id, data_cid, rating, reviews, type, address, gps_coordinates } ] }`
(scrapes `google.com/maps/search`, best-effort per card; Google's own anti-bot `/sorry` CAPTCHA is detected and reported).

## Output

**standard schema.** Output `search_metadata`, `search_parameters`, `search_information`, `organic_results`, `images_results`, `local_results` (for `--maps`); my extra `page` is added.

```jsonc
{
  "search_metadata": { "status":"Success","engine":"google","google_url":"...","created_at":"...","processed_at":"..." },
  "search_parameters": { "engine":"google","q":"cat","google_domain":"google.com","hl":"en","num":10 },
  "search_information": { "query_displayed":"cat" },
  "organic_results": [ { "position","title","link","redirect_link","displayed_link","domain","site_name","snippet","snippet_highlighted_words","thumbnail","images" } ],
  "images_results": [ { "position","thumbnail","original","original_width","original_height","link","source","title","snippet" } ],
  "page": { ... }
  "searchUrl": "https://www.google.com/search?q=cat&hl=en&num=10",
  "fetchedAt": "...",
  "page": { "title", "url", "description", "canonical", "text", "meta", "jsonLd" },
  "results": [
    {
      "position": 1,
      "title": "Cat",
      "url": "https://en.wikipedia.org/wiki/Cat", // real URL when resolvable, else null
      "sourceUrl": "https://www.google.com/goto?url=...", // raw href Google rendered
      "domain": "en.wikipedia.org",               // always set
      "snippet": "The cat (Felis catus)...",
      "displayedUrl": "https://en.wikipedia.org › wiki › Cat",
      "siteName": "Wikipedia",
      "images": [ { "src","alt","title","width","height","link","domain" } ] // thumbnails; link/domain = this result (favicons excluded)
    }
  ]
}
```

Notes: `url` is best-effort — Google hides real targets behind `/goto?url=TOKEN`
redirects which it rate-limits; `domain` always comes from Google's own `<cite>`
and is reliable. Google's "People also ask"/nav links are filtered out.

Library use: `import { searchGoogle } from './dist/index.js'`.

## Docs
Full documentation in [`docs/`](docs/README.md).

## Attribution / forking
Free to use and alter (Apache-2.0), **but you may not remove or hide that your work is a fork of this repository.** Keep attribution to **web-Extract** + original repo URL + upstream copyright; mark modifications; keep `LICENSE`/`NOTICE`. See [ATTRIBUTION.md](ATTRIBUTION.md).
