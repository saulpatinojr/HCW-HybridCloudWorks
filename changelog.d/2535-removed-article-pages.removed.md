- **The 23 articles the owner took down are off the site for good.** On 2026-12-30 the owner took every published article down.
  Their pages stayed up, because the site builds a page for each article on a list kept in the repository, and that list still had
  all 23. It is now empty, so none of those pages is built, and both the short addresses and the 23 older ones that redirected to
  them answer 404 ("not found"), which tells a search engine to drop them. The article lists also stop reading the older `blogs`
  storage: it still held copies of five of the 23, and with the main list empty those five had come back on `/articles`, `/azure/blog`
  and `/aws/blog`. The nightly content job counts articles by the pages it builds, so a provider with none loses its Articles menu
  link and its place in the sitemap. The next published article gets its page, its menu link and its place on `/articles` back by
  itself after the nightly run. Works against the server that is live today; no server change.
