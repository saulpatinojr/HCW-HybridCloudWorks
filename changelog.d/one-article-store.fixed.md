- **An article taken down is now taken down everywhere: no public route reads the older article store.** The database
  has an older place for articles, `blogs`, that still held copies of five articles the owner had taken down. No page
  showed them, but the public API still answered them to anyone who asked by name or listed that store. The single-article
  route and the section counts now read `content` only, and a list that asks for the older store gets an ordinary empty
  answer. The website's code, framework and design lists no longer fall back to it. Nothing stored was changed or deleted.
  On Live Pages, the checkbox for older pages adds nothing once the server is deployed. This is step 1 of
  [ADR 0064](docs/decisions/0064-one-article-store.md).
