- **Server: a setting and a public read for which items the home page features.** A new platform setting, `home-featured`, holds
  an ordered list of references for each home page section that features items: up to three designs (each by its provider and the
  last part of its address) and up to four tools (each by its id). It is saved like every other setting (editor, and a save names
  the version it replaces) and refuses a list past its bound, an item named twice and any field it does not name. A new anonymous
  read, `GET public/home/featured`, answers those lists and nothing else, cached for five minutes; when the setting cannot be read
  it answers empty lists, which mean "the site's default". Nothing a visitor sees changes with this: the website half, which adds
  the admin field and makes the home page read the choice, follows once this is deployed. Server code: live only after the next
  server deploy.
