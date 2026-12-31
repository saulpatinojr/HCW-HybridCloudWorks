- **Labs: the site's read-only lab token stays out of the lab host's log.** The site sent the token in a header
  that the lab host's web server can write into a warning when an answer is cut off. It now goes in the header
  that server hides. The token and what it may do are the same.
