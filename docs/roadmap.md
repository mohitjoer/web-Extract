# Roadmap

| Phase | Work |
|---|---|
| **0** ✅ | Apache-2.0, `engines`, CI, fixture/offline tests, error model, `--resolve-urls`, cache, delays, provider seam, pure parser, versioned canonical schema, name-scrub |
| **1** | monorepo split `schema`/`parsers-*`/`provider-*`/`fetch-*`/`core`; selectors data; `searxng`; **DCO, semver, CHANGELOG** |
| **2** | JSON-Schema/OpenAPI artifact; REST `GET /search.json`; **schema-compatible** endpoint; Docker + Helm; one-command try |
| **3** | official-API providers; **MCP server**; OpenTelemetry + Prometheus (`provider`,`parse-drift`,`CAPTCHA`); parser canary → auto-issue |
| **4** | `people_also_ask`, `knowledge_graph`, `answer_box`, news/shopping/videos; more engines; docs site; `PARSE_DRIFT`/`QUOTA` detection; `--proxy` |

**Not done / not planned:** CAPTCHA solving; proxy lists; IP rotation; hosted public scraper; signed releases + SBOM + Dependabot (nice-to-have).

**Sustainability (later):** GitHub Sponsors; paid support/SLAs; hosted version using **only official providers**.
