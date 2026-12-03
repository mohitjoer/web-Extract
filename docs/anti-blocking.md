# Anti-blocking

Reducing triggering CAPTCHA. **Not defeating it** (see responsible-use).

- **One request per search.** Single `page.goto`; no consent-click; `waitForSelector` isn't network. **No retry.**
- **`/goto` opt-in `--resolve-urls`.** Default off → `link:null`, `domain` from `<cite>`. On adds N `/goto` requests, itself a blocking trigger.
- **SQLite cache** (`node:sqlite`, `.web-extract-cache.sqlite`): same query never sent again. `--no-cache`. Cached → `cached:true`, no request.
- **Spacing:** random `WEB_EXTRACT_MIN_GAP_MS`(2000)+`rand(0,WEB_EXTRACT_MAX_GAP_MS)`(5000); `lastSearchAt` persisted across runs.
- **CAPTCHA pause:** `/sorry`, `#captcha-form`, `.g-recaptcha`, `consent.google.com` → mark `WEB_EXTRACT_CAPTCHA_PAUSE_MS`(60s, persisted), throw `CAPTCHA`, **no retry**; per-provider circuit breaker + ordered fallback.
- **Persistent profile:** `chromium.launchPersistentContext(.web-extract-profile)`; `WEB_EXTRACT_PROFILE`; `channel:'chrome'`→bundled; consent cookies; **each user's own IP** + cached offline development.

**Honest:** Google `/sorry` reCAPTCHA can't be answered automatically; detection + pause + fallback reduces it, doesn't defeat it. `node:sqlite` experimental.
