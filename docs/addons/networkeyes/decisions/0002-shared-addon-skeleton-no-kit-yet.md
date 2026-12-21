# ADR-0002: One shared AddOn skeleton convention across the Python AddOns; no `hcw-addon-kit` package yet

- **Status:** Accepted, 2026-10-10
- **Scope:** the two Python lab AddOns, `HCW-CloudAssessor_AddOn` and `HCW-NetworkEyes_AddOn`

This decision was recorded first in the Cloud Assessor AddOn, and it applies to both repositories as written. Until
2026-12-21 the NetworkEyes AddOn kept a word-for-word copy in its `docs/adr/` folder, under a header saying where it
came from. To keep one source of truth, that copy was not moved here: the record is the Cloud Assessor AddOn's.

**In short:** the Python AddOns implement the same website contract (the flat `/api/health` answer, the error
envelope, the security headers, exact-origin CORS, fail-closed human verification, upload limits and a rate limit),
so they follow one shared skeleton, module for module. A shared package (`hcw-addon-kit`) is not made yet, because
extracting it before the second Python AddOn had run against real traffic would freeze guesses. The two AddOns may
differ only where their subject differs (ingestion, rules, scoring, reports); a difference in the shared contract
layer is a bug in one of them. When the package is made, both adopt it together and this record is superseded.

Read the full record:
[ADR-0002 in the Cloud Assessor AddOn](../../cloud-assessor/decisions/0002-shared-addon-skeleton-no-kit-yet.md),
now on this site with the rest of that AddOn's records.
