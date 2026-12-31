- **Content: a piece shows what was made from it, what it still lacks, and what points at it before you delete it.**
  The review page and the Editor's Metadata tab have a new panel, "Made from this piece". It lists the social posts,
  newsletters, audio lessons and books, podcast transcripts, evidence, recordings, images and other pieces that hold a
  link to this one, each with a link to its own page. Above the list is a short checklist (summary, cover image, web
  address, audio, social post, newsletter). The checklist is advice and never stops a publish. When you delete one
  piece, on Drafts, the Review queue, the Archive or a framework's review page, the question now lists what still
  points at it. Deleting does what it always did: nothing on the list is removed or cancelled. A place that could not
  be read is named, never shown as empty. The list is read from those records each time (`GET cms/content/{id}/outputs`,
  editor role, no agent key), and until the server is deployed the panel and the question say it needs the next
  server update.
