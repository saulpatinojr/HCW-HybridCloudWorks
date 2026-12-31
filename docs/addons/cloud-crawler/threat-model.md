# Threat model (lab edition)

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/security/threat-model.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below is unchanged apart from its
    links; a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.

What the lab protects, what could go wrong, and what stops it. Each control names the code or the test that holds it.

| Asset | Threat | Control |
| --- | --- | --- |
| A visitor's upload and result (resource ids, subscription ids, tags, the decision's text) | Another visitor reads it | The result id is a random UUID and the owner token is random (`secrets.token_urlsafe(24)`), shown once; only its SHA-256 is kept and it is compared in constant time (`store.py`). An unknown id, a wrong or missing token and an expired result all answer the same `404`. Results are in memory only, expire after 120 minutes (swept every 60 seconds), can be deleted at once, and a restart empties them. |
| | It reaches the logs | One guarded writer (`security/logging.py`) passes every event through `assert_no_visitor_data`, so a log line carries counts, durations, flags and fixed words only; a failed upload is logged by the class name of its exception, and so is any other error from the first release after 2026-12-30 (before that its text was scrubbed and logged, and the server program could still print an unhandled error whole). No evidence content is kept once the result is built (`evidence.py`). `tests/security/test_content_free_logging.py`. |
| | It reaches an error answer | `details` carries codes, counts, positions and field paths, never an uploaded value ([the lab's HTTP API](api.md)). |
| | A downloaded report acts on what it carries | In `report.md`, text from the upload has the characters Markdown and HTML act on written as entities (`analysis.py`, `tests/security/test_report_markdown.py`). In `findings.csv`, text that a spreadsheet would run as a formula has an apostrophe in front, at the start of a cell (the engine) and after a semicolon or a line break (`analysis.py`), where a computer with semicolon-separated lists starts a new cell. The pane writes dynamic text as text, never as HTML. |
| The service | Too much work | A 5 MB body limit checked before and while reading, and 30 seconds to arrive (`security/limits.py`); 5,000 rows, 5 files, 20 claims, 25,000 claim-times-resource checks, and bounds on nesting and counts ([the lab's HTTP API](api.md#limits)); 200 results and 64 MB held, oldest dropped first, with one client held to a tenth of the results and a quarter of the bytes (`store.py`); 10 uploads per client per 10 minutes with `Retry-After`; 2 evaluations at once and `503 overloaded` beyond (`security/ratelimit.py`). The container is held to 512 MB, 256 processes and one CPU. `tests/security/test_upload_abuse.py`, `test_upload_hardening.py`. |
| | Automated uploads | Human verification on `POST /api/uploads`, checked before the body is read, and the verification must have been made for this tool (`security/turnstile.py`). **It fails closed:** with no secret, uploads answer `503 turnstile_not_configured`. The only way past is `CC_ALLOW_NO_TURNSTILE=1` with no secret set, for local runs, logged as a warning at startup. The order of the checks is in `routes/uploads.py`; `tests/unit/test_upload_api.py`. |
| | A forged client address | The address is the connection's peer; the first `X-Forwarded-For` value is used only with `CC_TRUST_PROXY=1`, which is set only behind the lab host's reverse proxy, and only when it is an IP address. An IPv6 client counts as its /64 (`security/limits.py`). |
| | Reading files outside the pane | Static files must resolve under the configured folder; samples are served from a fixed list of four names; report files from a fixed list of four (`routes/static.py`, `routes/samples.py`, `routes/uploads.py`). |
| | Framing by another site, or script injection | The Content-Security-Policy is `default-src 'self'` with no inline script; the verification origin is admitted only when a site key is set; `frame-ancestors` comes from `CC_FRAME_ANCESTORS` and defaults to `'none'` (then `X-Frame-Options: DENY` is sent too) (`security/headers.py`). |
| | Calls from other origins | CORS (the browser rule for calls between sites) allows only the exact origins in `CC_ALLOWED_ORIGINS`, empty on the lab host; a preflight from any other origin answers `403`, and there is never a wildcard (`security/cors.py`). |
| Azure estates | The lab reaching Azure | No cloud library is installed, and `edition.py` refuses to start when `azure`, `msal` or `boto3` can be imported or when any of `IDENTITY_ENDPOINT`, `MSI_ENDPOINT`, `AZURE_CLIENT_SECRET`, `AZURE_FEDERATED_TOKEN_FILE`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` is set. The lab collects evidence handed to it and never fetches any (ADR 0001); `/api/health` reports `azureConnectivity: disabled-by-design`. `tests/security/test_edition_boundary.py`, and the same proof inside the built image in `ci.yml` and `publish-images.yml`. |
| Credentials | A page that asks for them | The pane has no credential field: its only inputs are file pickers, and it has no sign-in (`tests/security/test_edition_boundary.py`). The notice says what is never asked. |
| The result | Being taken for an audit | Every result says it is not an audit: in the upload answer, the full result, the last line of `report.md`, `report.json` and the file `NOT-AN-AUDIT.md`. Verdicts come from the engine's detectors, never from a model, and `unknown` lowers coverage, never the score. |
| The website | Forged pane messages | The pane posts its state only to the origins in `siteOrigins`, never to `*` (`web/app.js`, `tests/contract/test_health_shape.py`). |
| Supply chain | Tampered dependencies, base image or actions | `uv.lock` with hashes, installed with `pip --require-hashes --no-deps`; the engine is a release wheel pinned by sha256; the base image is pinned by digest and follows the website's pin (`base-update.yml`); every action is pinned by full commit; the image is scanned before it is published and published with provenance, a bill of materials and an attestation (`publish-images.yml`); `pip-audit` runs weekly (`security.yml`). |

Secrets: the only one is `TURNSTILE_SECRET`. On the lab host it comes from the host vault
(`vault_addon_cloud_crawler_turnstile_secret`); it is read once and never echoed or logged. The site key and the other
settings are public.

Out of scope for this edition: sign-in, stored data, approvals, and anything that reads Azure. Those belong to the App
(`HCW-CloudCrawler_App`). Out of scope by design: anything that would need a credential.

How to report a problem: [`.github/SECURITY.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/.github/SECURITY.md).
