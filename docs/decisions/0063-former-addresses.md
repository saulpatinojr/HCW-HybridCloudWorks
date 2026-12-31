# ADR 0063: Former addresses redirect to the new page

**Status:** Proposed (built in the pull request that adds this record; accepted when the owner merges or says so)
**Decision date:** 2026-12-30
**Owners:** Workload owner and architecture owner

## Context

A published piece has an address, such as `/azure/blog/<name>`. The last part is its slug (the name in the
address). The address can change in three ways: the Slug control on the
[Publish page](https://hybridcloudworks.com/admin/publish) gives it a new name, a republish moves it off a
name another piece holds, or an editor saves a different provider.

Until now nothing remembered the old address. Links in sent newsletters, social posts, bookmarks and search
engines led to "not found" once the site was next built. The two times it mattered (23 articles in November
2026, one design in December) the redirects were typed by hand into `frontend/staticwebapp.config.json`, the
file that tells the web host how to answer each address.

How an address works today:

- The website is built ahead of time into files. The nightly content job asks the server for the published
  pieces and writes `frontend/data/content-manifest.json`; the build makes one page for each. A page that was
  not built answers 404, although the app then still tries to show it in the browser.
- The page is built at the path its provider, kind and slug give. The address *stored* on the piece can lag
  behind: a save that changes the provider moves the page and leaves the stored address.
- The canonical link (the address a page tells search engines is its main one) and the sitemap both come from
  the pages that were built, so they already name the new address only.

## Decision

1. **The list is on the piece.** `formerAddresses` holds at most 10 rows, newest first, each a path and the time
   the piece left it. The server writes it, in the same write that moves the piece. A save that names it is
   refused and a create leaves it out, for a person and an agent key alike
   (`functions/src/lib/cms/former-addresses.js`).
2. **Only a path of a piece on this site is kept:** `/<provider>/<section>/<name>`. It is checked when it is
   written, when the server lists it, when the nightly job reads it and when the site is built. A whole web
   address never passes, so this can never send a visitor to another site.
3. **The redirect is a real HTTP 301** ("moved for good"), which search engines follow. The nightly job puts the
   pairs in the manifest (`redirects`), and the build turns each into a rule of the staged host file
   (`frontend/scripts/former-address-routes.mjs`).
4. **Which address wins:**

   | Case | What happens |
   |---|---|
   | A became B, then C | A and B both go straight to C |
   | A live piece uses the old address now | The live piece's page is shown; no redirect |
   | The piece is unpublished or deleted | No redirect: the old address answers 404, like the piece |
   | Two pieces once had the address | It goes to the one that left it last |
   | The piece moves back to an old address | That address comes off the list |
   | Only capital letters changed | No redirect, because the host may read both as one address |
   | A rule for the address was typed by hand | The hand-typed rule stays |

   A redirect's target is always a built page and its source never is, so a loop cannot be made.

## Consequences and accepted risks

- **It takes effect at the next site build,** normally the morning after: the nightly job runs at 06:15 UTC,
  opens a pull request, and its merge deploys the site. Until then the old page is still there, so an old link
  works the whole time. The *new* address answers 404 to a search engine until that build, as any new piece does
  today, while a visitor's browser shows it.
- **The server must be deployed first.** Until it is, no address is remembered and the site builds as before.
- **There is a size limit.** Azure Static Web Apps accepts a host file of at most 20 KB
  ([Configure Azure Static Web Apps, Restrictions](https://learn.microsoft.com/azure/static-web-apps/configuration#restrictions),
  read 2026-12-30). The page names no limit on the number of rules. The staged file is about 9 KB today and a
  redirect takes about 120 to 250 bytes, so there is room for roughly 40 to 90. If they do not all fit, the newest
  are kept, the build prints a warning for each one left out, and the deploy goes on.
- **Moves made before this change are not remembered.** No published piece needs one: every article was taken
  down on 2026-12-30.
- A link clicked inside the app does not go through the host, so it is not redirected. The lists and related
  links the app draws are read live and carry the new address.

## Alternatives considered

- **Resolve old addresses in the public read.** It works at once, but the page would answer 404 and then change,
  search engines would not follow it, and every wrong address would cost a second database query.
- **A small page at each old address that forwards the browser.** No size limit, but it answers 200 and is not a
  true redirect. It is the way out if the limit is ever reached.
- **Rules at Cloudflare, in front of the site.** A second place to keep in step, and a write to the live zone for
  each change.
- **Keep typing them by hand.** It was forgotten in between, and needs a pull request for each.

## Validation and revisit triggers

- The redirect test, `frontend/scripts/former-address-routes.test.js`, follows one piece from the server's write to
  the rule in the host file.
- After the first real change of address: the old address answers `301` with the new one in `Location`.
- Revisit when the build prints the size warning.

## Related decisions and references

- [ADR 0064](0064-one-article-store.md), which store articles live in
- [How it is built](../architecture/how-it-is-built.md)
- [Configure Azure Static Web Apps](https://learn.microsoft.com/azure/static-web-apps/configuration)
