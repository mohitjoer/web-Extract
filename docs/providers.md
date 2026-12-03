# Providers

**One schema, many providers.** No vendor lock-in, no named third-party plugin.

## `SearchProvider`
```ts
interface SearchProvider {
  name: string;                                   // neutral name
  search(query: string, opts: ProviderQuery): Promise<SearchExtraction>;
}
interface ProviderQuery { num: number; resolveUrls?: boolean; extra?: Record<string, unknown>; }

registerProvider(myProvider);   // add your own
listProviders();                // names
```
Failures throw `ProviderError(code, provider, message)` with a fixed `ErrorCode`.

## Router
```ts
await routedSearch(query, num, ['google-browser', 'searxng', 'my-provider'], { resolveUrls });
```
- **ordered fallback**: try each in order; collect errors; throw last.
- **per-provider circuit breaker**: `CAPTCHA`/`BLOCKED` pauses a provider (`providerPausedUntil:<name>`, persisted); paused providers are skipped.
- `searchGoogle()` uses `['google-browser', 'searxng']` (or just `google-browser` with `searxngFallback:false`) + cache.

## Built-in providers
- **`google-browser`** — optional scraping provider (Playwright; one request; `/goto` opt-in). **Not in core; users enable it.**
- **`searxng`** — SearXNG metasearch `format=json`; `SEARXNG_URL` / `--searxng-url`; SearXNG aggregates many backends with their own rate limits.
- **`byo-html`** — `extractFromHtml(html, baseUrl, query)`: you fetch; we parse (no network). **bring-your-own-fetch.**

## Official-API providers (roadmap)
Register any provider implementing `SearchProvider`. **No named-vendor plugin shipped**; no `provider-*` for any third-party product. `formatSearch` works on whatever a provider returns.
