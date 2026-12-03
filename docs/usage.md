# Usage

Requires **Node ≥ 22.18** (uses `node:sqlite`) + a browser (system Chrome preferred, bundled Chromium fallback).

## Setup
```bash
npm install
npx playwright install chromium   # only if no system Chrome
npm run build
```

## CLI
```bash
node dist/index.js "cat"                  # search -> canonical JSON
node dist/index.js "cat" --num 20         # request ~20
node dist/index.js coffee --maps          # map section
node dist/index.js "cat" --md             # Markdown instead of JSON (alias --markdown)
node dist/index.js "cat" --resolve-urls   # resolve redirects to full URLs (adds N requests; off by default)
node dist/index.js "cat" --no-cache       # bypass cache
node dist/index.js "cat" --no-searxng     # don't fall back
node dist/index.js "cat" --searxng-url http://localhost:8080
npm start --silent -- "cat"               # builds + runs; --silent keeps stdout pure JSON
```
`npm test` · `npm run typecheck`.

## Library
```ts
import { searchGoogle, searchGoogleMaps, formatSearch, formatMaps,
         toMarkdown, toMarkdownMaps, parseGoogleSerp, extractFromHtml,
         routedSearch, registerProvider, listProviders } from 'web-extract';

const res = await searchGoogle('cat', 10, { resolveUrls: false, noCache: false, searxngFallback: true });
const json = formatSearch(res, 10);          // canonical SearchResponse
const md   = toMarkdown(json);               // Markdown
// maps:
const m = formatMaps(await searchGoogleMaps('coffee'));
// pure / bring-your-own-HTML (no network):
const p = await extractFromHtml(savedHtml, 'https://www.google.com/search?q=cat', 'cat');
```
`searchGoogle`/`searchGoogleMaps` also available from `dist/index.js` after `npm run build`.
