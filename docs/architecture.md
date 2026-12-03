# Architecture

```
            API / CLI / (MCP: roadmap) ─►  searchGoogle / searchGoogleMaps
                         │
            routedSearch ─ router: pick provider → cache → rate-limit → circuit breaker → ordered fallback
                         │
        ┌────────────────┼────────────────┐
   google-browser     searxng          byo-html  (+ any registerProvider)
   (optional fetch)   (meta-search)    (user-fetched HTML)
        └────────────────┼────────────────┘
                         ▼
   PARSERS (pure, no network)  extractInPage / extractMapsInPage / parseGoogleSerp   [selectors.json]
                         ▼
   CANONICAL SCHEMA (versioned)  formatSearch / formatMaps   [schema_version + parser_version]
```

- **Fetch ≠ parse.** Pure parsers are testable offline; fetching is a separate optional provider. **Core contains no scraping.**
- **Cache** SQLite + state. **Rate limit** token-bucket-ish spacing. **Circuit breaker** per provider. **Fixed error model.**
- **Single package** today; **monorepo `packages/*`** on roadmap (`schema`,`parsers-*`,`provider-*`,`fetch-*`,`core`,`server`,`mcp`,`cli`).
