# Output bundle

*Moved from `docs/demo/output-bundle.md` in the AddOn repository on 2026-12-21. The AddOn keeps no documentation folder of its own; see the [section index](index.md).*

After a run the visitor can download one zip file, `assessment-<first 8 characters of the id>.zip`, that holds everything the explorer worked out. This is what is inside.

Layout is exactly the §20 contract: `README.md`, `manifest.json` (sha256 per file, edition, timestamp, input hash, rules
version/checksum, app version, confidence summary, validation status), `LAB-NOT-FOR-PRODUCTION.md` (named `DEMO-NOT-FOR-PRODUCTION.md` until the App release that renames the edition reaches the lab) (lab) or
`VALIDATION-STATUS.md` (authenticated), `reports/`, `terraform/` (modules by separation of concerns), `scripts/powershell`,
`scripts/azure-cli`, `runbooks/` (pre-migration, migration, cutover, validation, rollback), `validation/` (checklist,
reconciliation plan, test plan), `evidence/` (rules used, assumptions, provenance). Golden copies of the sample's key
files live in `samples/expected-reports/` of the [App repository](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/tree/main/samples/expected-reports).
