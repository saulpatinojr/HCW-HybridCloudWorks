- **App release pages: what to do when a release may already be public.** GitHub now locks a published release in the
  four App repositories, and the tag of a deleted one can never be used for a release again. The MigrateOrchestrator
  release runbook still said to delete a wrong public release and called the lock a decision for later. It now says to
  leave a public release, delete only an entry marked "Draft", and ship the next version. The NetworkEyes, Cloud
  Crawler and Cloud Assessor pages say the same. ADR 0044 records that NetworkEyes no longer uses `gh release create`
  with files, because it could delete a published release, and the Cloud Crawler pages name `v0.5.0` as the latest
  release.
