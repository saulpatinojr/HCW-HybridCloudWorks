# Routes to add to the website

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page was `docs/website-integration/routes.md` in the [HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn) repository. That
    day the owner moved the AddOn's documentation to this site, so this is now the only copy. A path the text
    names (such as `src/network_assessment/edition.py` or `.github/workflows/ci.yml`) is a file in that
    repository.

The website shows this AddOn on exactly one page. This short page lists that page and the places in the website
repository that must know about it.

| Route | Page | Notes |
|---|---|---|
| `/tools/network-assessment` | `frontend/src/pages/tools/NetworkAssessmentPage.jsx` -> `<AddOnPanePage addonId="network-assessment" />` | One `lazyPage` wrapper in `App.jsx` (routes stay hand-declared, not a `:id` parameter); `staticRoutes.networkAssessment` in `frontend/src/lib/routeFactory.ts` |

- Pre-render: `frontend/scripts/prerender-entry.jsx` derives `ADDON_ROUTES` from the catalogue, so this route pre-renders once
  the row exists; while the row is `coming` the built page is the explainer (title, summary, `comingReason`, a link back).
- Route inventory: one entry for `/tools/network-assessment`; `frontend/src/lib/routes-are-complete.test.js` expects it declared and
  pre-rendered.
- Tools page: the site's header has one Tools link. The AddOn is listed on the Tools page (`/tools`) and in the
  homepage's tools strip, both read from `frontend/src/data/tools/toolsIndex.js`, once its catalogue row is `available`;
  the site search lists it from the same row.
- No provider-scoped variant (`/azure/tools/network-assessment` is not created); `providers: ['azure']` is hub-card metadata.
- The AddOn's own routes are in [`api/openapi.yaml`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/api/openapi.yaml); the site calls only `GET /api/health`, server side, through the
  status proxy.
