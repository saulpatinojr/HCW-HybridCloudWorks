- **Live pages: the "Include pages from the old blog" box is gone, and so is the Social hub's second look in the old
  article store.** Since [#2558](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2558) the server answers an
  empty list for the older store, so neither did anything
  ([ADR 0064](docs/decisions/0064-one-article-store.md)). The counter that recorded the second look,
  `POST cms/telemetry/legacy-blogs-read`, is removed too. On the Social hub's Published tab each page no longer carries a
  "Content" label, because there is only one place it can come from. Nothing stored is changed or deleted.
