- **Labs: a visitor's lab is opened with a key for that one lab, on the server's side (ADR 0065, accepted).**
  Visitors no longer get a Coder user each. One ordinary account for each visitor place owns the workspace, and
  the site makes a key that opens only that workspace and ends with the session. The key is given to the visitor
  once and never stored. When a session ends, the key is deleted first. Visitor sessions are still switched off,
  and nothing here runs until they are switched on.
