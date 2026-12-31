- **The first published article no longer stops the site from building.** The build refuses a page with under 420 characters
  of text, because that is how a page that failed to draw looks. The Articles page with one article and a short summary has
  about 410, so publishing the first article could have stopped every deploy. The page now says when it holds real articles,
  and the build accepts it at any length. Every other page is checked as before.
