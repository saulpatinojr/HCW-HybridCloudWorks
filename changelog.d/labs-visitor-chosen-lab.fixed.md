- **Labs: a visitor session asks for the lab the visitor chose.** The request that makes a visitor's workspace left
  out the chosen lab, so the workspace service would have opened its default lab, "Terraform validate", every time.
  The lab's id is now sent as the workspace template's `lab` setting. A lab that is not on the site's list is refused
  before anything is asked for. Visitor sessions are still switched off, so nobody had met this; it was found by
  reading the code.
