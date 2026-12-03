# Canonical schema

Versioned, provider-agnostic JSON. **No third-party product is named.** `formatSearch` → `SearchResponse`; `formatMaps` → `MapsResponse`. (A formal JSON-Schema/OpenAPI artifact is on the roadmap; types are in `src/index.ts`.)

## `SearchResponse`
```jsonc
{
  "schema_version": "1",
  "parser_version": "google@1",       // per-provider parser version
  "provider": "google-browser",       // neutral provider name; "unknown" if absent
  "status": "success",                // success | partial | error
  "errors": [],                       // [{ name, message, code, provider }]
  "cached": false,
  "search_metadata": { "status", "engine", "google_url", "created_at", "processed_at" },
  "search_parameters": { "engine", "q", "google_domain", "hl", "num" },
  "search_information": { "query_displayed" },
  "organic_results": [ /* OrganicResult */ ],
  "images_results":  [ /* ImageResult */ ],
  "page": { /* PageMetadata (extra, not in base schema) */ }
}
```

### `OrganicResult`
`position` · `title` · `link` (real URL or **null**; only filled with `--resolve-urls`) · `redirect_link` (raw provider href; may be a redirect wrapper) · `displayed_link` · `domain` (no leading `www.`; reliable) · `site_name` · `snippet` · `snippet_highlighted_words` · `thumbnail` · `images: ResultImage[]`.

### `ImageResult`
`position` · `thumbnail` · `original` (= thumbnail unless known full-res) · `original_width` · `original_height` · `link` · `source` (domain) · `title` · `snippet`.

### `ResultImage` / `PageImage`
`src` · `alt` · `title` · `width` · `height` · `link` · `domain`. `organic_results[].images[].link/domain` = the result. Page images exclude favicons.

### `PageMetadata` (`page`, extra)
`title` · `url` · `description` · `canonical` · `text` (rendered innerText) · `meta` · `jsonLd` · `images`.

## `MapsResponse`
`schema`-style `search_metadata` (`engine:"google_maps"`), `search_parameters`, `local_results.places[]`:
`position` · `title` · `link` · `place_id` · `data_id` · `data_cid` · `rating` · `reviews` · `type` · `address` · `gps_coordinates { latitude, longitude }`.

## Fixed error codes
`BLOCKED` · `CAPTCHA` · `PARSE_DRIFT` · `TIMEOUT` · `QUOTA` · `UNKNOWN`. On hard failure the CLI prints `{ "status":"error", "schema_version", "errors":[…], "blocked"? }`. **Never silent empty.**

## `status`
`success` (organic results present) · `partial` (none, but no thrown error) · `error`.
