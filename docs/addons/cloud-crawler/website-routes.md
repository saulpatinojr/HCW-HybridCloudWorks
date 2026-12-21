# Routes on the website

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/website-integration/routes.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below was moved unchanged apart from its
    links; a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.
    Its facts were checked against the code on 2026-12-21 and corrected where they had changed.

| Route | Page | Notes |
|---|---|---|
| `/tools/cloud-crawler` | `frontend/src/pages/tools/CloudCrawlerPage.jsx` -> `<AddOnPanePage addonId="cloud-crawler" />` | One `lazyPage` wrapper in `App.jsx` (routes stay hand-declared, not a `:id` parameter); `staticRoutes.cloudCrawler` in `frontend/src/lib/routeFactory.ts`. Added by website pull request #1351; the row became `available` in website pull request [1413](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1413). |

- Pre-render: `frontend/scripts/prerender-entry.jsx` derives `ADDON_ROUTES` from the catalogue, so the route is pre-rendered. While
  a row is `coming` the built page is the explainer (title, summary, `comingReason`, a link back) and frames nothing; this
  row is `available`, so its page holds the pane.
- Tools page: the site's header has one Tools link. The AddOn is listed on the Tools page (`/tools`) and in the
  homepage's tools strip, both read from `frontend/src/data/tools/toolsIndex.js`, once its catalogue row is `available`;
  the site search lists it from the same row (once the website has been deployed). A real-browser check of the `coming` page on 2026-10-24 found no link to it from `/azure`.
- No provider-scoped variant (`/azure/tools/cloud-crawler` is not created); `providers: ['azure']` is hub-card metadata.
- This AddOn's own routes are described in [the lab's HTTP API](api.md); the site calls only `GET /api/health`, server side,
  through the status proxy. The pane (inside the frame) calls `POST /api/uploads`, `GET` and `DELETE /api/uploads/{id}`,
  `GET /api/uploads/{id}/files/{name}` and `GET /api/samples/{name}` on its own origin, with the visitor's human-verification
  token and owner token as headers. The frame URL carries `?theme=` only; the pane reads nothing else from the query.
