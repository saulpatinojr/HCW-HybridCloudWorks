- **An old address of a published piece leads to its new one.** When a piece gets a new name in its address, or a new provider,
  the server now keeps the old address on the piece, and the next site build answers it with an HTTP 301 ("moved for good") to the
  new page. A live page always wins over an old address, and a piece that was taken down has no redirect. It starts once the
  server is deployed; until then nothing changes ([ADR 0063](docs/decisions/0063-former-addresses.md)). A second record,
  [ADR 0064](docs/decisions/0064-one-article-store.md), sets out what the two article stores hold and proposes keeping only
  `content`; it changes nothing yet.
