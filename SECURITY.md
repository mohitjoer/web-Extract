# Security

## Reporting a vulnerability
Please report security issues **privately** rather than opening a public issue.
Use GitHub's "Report a vulnerability" (Security → Advisories) or email the maintainer.
We aim to acknowledge within 72 hours and to ship a fix or mitigation promptly.

## Supported versions
This is pre-1.0; only the latest `0.x` is supported.

## Scope
- This tool launches a real browser and (in optional scraping mode) makes network requests.
- **No CAPTCHA solving, no proxy lists, no IP rotation are bundled.** An optional `--proxy` is passthrough only.
- Parsing is separated from fetching; the pure parser (`parseGoogleSerp` / `extractFromHtml`) performs no network I/O.
- No secrets are required by default. Any provider keys (official APIs, SearXNG, etc.) are read from your environment; never commit them. `.web-extract-cache.sqlite` / `.web-extract-profile` may contain session cookies — they are git-ignored; don't share them.
