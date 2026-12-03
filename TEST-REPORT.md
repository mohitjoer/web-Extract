# Test report

`web-Extract` — hard test pass. **Not pushed; user will push.**

## Deterministic checks
| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **PASS** (`tsc --noEmit` clean) |
| Build | `npm run build` | **PASS** (emits `dist/`, no errors) |
| Unit + offline tests | `npm test` | **4/4 PASS** (`node --test test.mjs test-offline.mjs`) |

### Unit (`test.mjs`) — pure logic
- `domainOfText` hostname extraction from `<cite>`-style strings.
- `isGoogleInternal` filtering (`/search`, `/goto`, `/maps`, `consent`, `gstatic`, `googleusercontent`; keeps organic Google-domain hits).

### Offline parser tests (`test-offline.mjs`) — no network
- `extractInPage` on saved real Google HTML (`test/fixtures/google-cat-rso.html`) → `results>=3`, `title`, `url`, `images`, `page`; served via `page.route` + `page.goto`.
- `extractMapsInPage` on saved real Maps HTML (`test/fixtures/google-maps-coffee.html`) → `>=3` places, `name`, `/maps/place`, `lat/lng`, `featureId`.
- **CI** runs the same on a clean checkout.

## Pure / bring-your-own-fetch (no network)
- `extractFromHtml(savedHtml, baseUrl, query)` → `provider:'byo-html'`, organic 9, `images_results`. **Verified.**
- `parseGoogleSerp(savedHtml, baseUrl)` → no-network DOM, organic 9. **Verified.**
- output contains **no third-party product name**. **Verified.**

## Live checks (this machine, system Chrome)
| Scenario | Result |
|---|---|
| `node dist/index.js cat` | `schema_version:1`, `provider:'google-browser'`, `status:'success'`, `cached`, `errors:[]`, `organic_results:9-10`, `images_results:18-25`, `domain` always, `link` null (no `--resolve-urls`) |
| `node dist/index.js cat --md` | Markdown; **`data:` base64 images skipped**; 52KB→6.8KB |
| `node dist/index.js cat --md --resolve-urls --no-cache` | real `link` for most results; some `/goto` remain (Google throttling); `domain` always |
| `node dist/index.js coffee --maps` | `local_results.places:7`, `place_id`, `data_id`, `data_cid`, `gps`, `rating`, `reviews`, `type`, `address` |
| `node dist/index.js cat --maps --md` | Maps Markdown |
| **One request per search** | single `page.goto`; no consent-click; no render-retry; no `/goto` |
| **`--resolve-urls` opt-in** | default off; `link:null` + `redirect_link` + `domain`; on adds N `/goto` |
| **SQLite cache** | `.web-extract-cache.sqlite`; 2nd same query served `cached:true`, no request; `--no-cache` |
| **Spacing** | `WEB_EXTRACT_MIN_GAP_MS`/`MAX_GAP_MS`, persisted `lastSearchAt` |
| **Persistent profile** | `.web-extract-profile` `launchPersistentContext`; `WEB_EXTRACT_PROFILE` |
| **CAPTCHA pause** | `/sorry`,`#captcha-form`,`.g-recaptcha`,`consent.google.com` → mark + `CAPTCHA`, no retry, per-provider pause + fallback. `CaptchaError`→`ProviderError('CAPTCHA',…)`. *(triggering a live `/sorry` is rate-dependent; detection logic verified, live trigger not forced.)* |
| **SearXNG fallback** | `routedSearch` ordered fallback; `searxng` provider `format=json`. *(**not verified against a live SearXNG instance**; no instance/key here.)* |
| **Provider registry** | `registerProvider`, `routedSearch`, `listProviders`, `providerPaused`. |

## Not verified / known limits (honest)
- **`/sorry` reCAPTCHA cannot be answered automatically**; reducing triggers + pausing + fallback, not defeating it. Real `google.com` fetching is flaky/rate-limited; results vary run to run; `link` best-effort `null`.
- **SearXNG** mapping not tested against a live instance.
- `node:sqlite` experimental warning (stderr).
- **`PARSE_DRIFT`** and **`QUOTA`** codes defined but not auto-detected; `PARSE_DRIFT` canary not built; `status:'partial'` on empty rather than `PARSE_DRIFT`.
- Google CAPTCHA blocking `google.com/search` can still occur (then `CAPTCHA` error + pause + fallback / `status:'error'`).

## Open-source / legal scaffolding
- **Apache-2.0** `LICENSE`, patent grant; SPDX `license:'Apache-2.0'`; `engines.node>=22.18`.
- **`ATTRIBUTION.md` + `NOTICE`**: use + alter allowed; **fork provenance can never be removed or hidden**; original repo URL placeholder.
- `SECURITY.md`, `NOTICE`, responsible-use, no-name guarantee, **`.github/workflows/ci.yml`**.
- **`docs/`** complete.

## CI gate (what a push should trigger)
`npm ci` → `npx playwright install --with-deps chromium` → `npm run typecheck` → `npm test` → `npm run build`.

**No commit/push performed.**
