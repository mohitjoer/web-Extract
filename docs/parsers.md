# Parsers

**Pure functions, no network.** `HTML in → canonical JSON out`. The most valuable part; contribute a parser by adding a saved page.

## `parseGoogleSerp(html, baseUrl)`
```ts
const { results, page } = await parseGoogleSerp(savedHtml, 'https://www.google.com/search?q=cat');
```
Uses a throwaway in-memory browser to build a DOM; **every request is fulfilled offline** (`page.route`). No network.

## `extractFromHtml(html, baseUrl, query)`
`parseGoogleSerp` + wrap → `SearchExtraction` with `provider:'byo-html'`. **bring-your-own-fetch**: feed HTML from your own proxy/render infra.

## `extractInPage(sel?)` / `extractMapsInPage()`
Self-contained functions run in the page; also exported for testing. `extractInPage` takes optional selector overrides.

## Offline development
- `test/fixtures/*.html` saved **real** rendered pages.
- `npm test` runs parser tests with `page.route` + `page.goto`, **no network**.
- **`__tests__`/fixtures:** contribute by saving a page + asserting fields.

## Selectors are data
`src/selectors.json` (versioned `version`, **fallback lists** per field, defaults embedded in-browser, override arg). When markup changes, **push a selector update**, not a code release.
