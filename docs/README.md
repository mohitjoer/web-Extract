# Documentation

**web-Extract — one schema for search results, any provider.** Vendor-neutral search layer: official APIs, SearXNG, your own browser fleet, or *bring your own fetch/HTML*. One integration, no lock-in. No third-party product is named; output shape is provider-agnostic.

- [Usage](usage.md) — CLI, flags, environment, library API
- [Canonical schema](schema.md) — versioned output, `status`, `errors`, fixed codes
- [Providers](providers.md) — `SearchProvider`, `registerProvider`, `routedSearch`, circuit breaker, fallback; `google-browser` / `searxng` / `byo-html`
- [Parsers](parsers.md) — pure parsers, no network, offline fixtures, selectors-as-data
- [Anti-blocking](anti-blocking.md) — one request, `/goto` opt-in, cache, spacing, CAPTCHA pause, persistent profile, SearXNG
- [Architecture](architecture.md) — router → cache → rate-limit → circuit breaker → parsers → schema
- [Responsible use & legal](responsible-use.md) — ToS, no scraping in core, no CAPTCHA solving, no proxies, trademarks
- [Roadmap](roadmap.md) — phases

See also: [README](../README.md) · [SECURITY](../SECURITY.md) · [NOTICE](../NOTICE) · [Apache-2.0 LICENSE](../LICENSE).
