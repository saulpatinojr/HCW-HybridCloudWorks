# Website integration

The website shows the Cloud Assessor AddOn in a sandboxed pane (a framed
page with limited permissions) at one route, `/tools/cloud-assessment`.
Nothing from the AddOn repository is installed into the website's own code.

## The integration guide stays in the AddOn repository

The full guide (the AddOn's identity, the catalogue row the website holds,
the status proxy, the pane messages, the sandbox and its capabilities, the
content security policy on both sides, the environment table, the copy rules
and the website's acceptance tests) is
[`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/INTEGRATION.md)
in the AddOn repository. It stays there, rather than on this site, because a
check reads it: the AddOn's weekly `guide-drift.yml` workflow compares the
catalogue row pasted in the guide with the website's real row and fails when
they differ (see the [add-on guide drift runbook](../../runbooks/addon-guide-drift.md)).
Until 2026-12-21 the guide was `docs/website-integration/integration-guide.md`.

## Routes to add to the website

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this part was `docs/website-integration/routes.md` in the
    AddOn repository
    [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn).
    The content was the same; only its last link was updated. The file paths
    in it are paths in the website repository.
    Its facts were checked against the code on 2026-12-21 and corrected where they had changed.

| Route | Page | Notes |
|---|---|---|
| `/tools/cloud-assessment` | `frontend/src/pages/tools/CloudAssessmentPage.jsx` -> `<AddOnPanePage addonId="cloud-assessment" />` | One `lazyPage` wrapper in `App.jsx` (routes stay hand-declared, not a `:id` parameter); `staticRoutes.cloudAssessment` in `frontend/src/lib/routeFactory.ts` |

- Pre-render: `frontend/scripts/prerender-entry.jsx` derives `ADDON_ROUTES` from the catalogue, so this route pre-renders once
  the row exists; while the row is `coming` the built page is the explainer (title, summary, `comingReason`, a link back).
- Route inventory: one entry for `/tools/cloud-assessment`; `frontend/src/lib/routes-are-complete.test.js` expects it declared and
  pre-rendered.
- Tools page: the site's header has one Tools link. The AddOn is listed on the Tools page (`/tools`) and in the
  homepage's tools strip, both read from `frontend/src/data/tools/toolsIndex.js`, once its catalogue row is `available`;
  the site search lists it from the same row.
- No provider-scoped variant (`/azure/tools/cloud-assessment` is not created); `providers: ['azure']` is hub-card metadata.
- The AddOn's own routes are in its
  [`api/openapi.yaml`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/api/openapi.yaml); the site
  calls only `GET /api/health`, server side, through the status proxy.
