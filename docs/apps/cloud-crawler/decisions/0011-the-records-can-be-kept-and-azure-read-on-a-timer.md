# 0011. The records can be kept, and Azure can be read on a timer

- **Status:** Accepted
- **Date:** 2026-12-26
- **Owners:** Hybrid Cloud Works owner (saulpatinojr)
- **Issue:** none

## Context

The appliance kept everything in memory: decisions, answers, results and what it had read. A restart or an update emptied
it, and it read Azure only when a person asked.
[Decision record 0010](0010-the-appliance-serves-its-own-web-page.md) gave it a page that people return to, and named a
saved ledger (the appliance's records) as a reason to look again. A decision that is gone after an update is of
little use, and drift (reality moving away from a decision) is found late when somebody has to remember to look.

Two rules set the limits. The App holds no secret, so storage could not be opened with a key. And the engine does no
reading or writing of its own, so keeping records had to be the appliance's work.

This is on the main line of work and not in a published release yet; it comes with the first release after 0.3.0.

## Decision

1. **Both are off by default.** Without a setting, the records stay in memory and nothing is read by itself.
2. **The records can be kept in one of two places:** a file (`CC_RECORDS_FILE`), or one blob, which is a file in Azure
   Storage (`CC_RECORDS_BLOB_URL`). They are one JSON document, read whole at start-up and written whole after each
   change, up to 32 MB.
3. **The blob is reached with the appliance's managed identity** (an identity Azure gives to a running resource, with no
   password) and plain HTTPS requests. No account key, no access link (SAS), no Azure SDK.
4. **The deployment makes the storage only when asked** (`keep_records`). Keys and anonymous access are switched
   off, and the appliance's identity gets one role, Storage Blob Data Contributor, on the one container. This narrows
   [record 0008](0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md), which gave that identity no Azure role:
   it still cannot read Azure.
5. **The storage account's public network address is accepted.** The Container Apps environment in use has no virtual
   network of its own, so there is no private way in. The identity is the protection; a request without it is refused.
6. **Records that cannot be read stop the start-up.** Starting empty would let the first save replace them. A save that
   fails is shown and tried again; it does not stop the program.
7. **One copy runs, but two may overlap during an update.** The rules for that moment:
    - Every write names the version it replaces. Storage refuses it when another copy wrote in between.
    - The refused copy reads what is there, puts the two together record by record, and writes again.
    - When people changed the same record in both, **the change stored first stands**. The other is counted, and the page
      tells people to look their decisions and reviews over.
    - What only a check wrote is settled by rule, without a notice: a person's answer wins over an open or expired
      review, a closed contradiction wins over an open one, and otherwise the one seen last.
8. **Azure can be read on a timer** (`CC_READ_EVERY_HOURS`, 1 to 168). It does what the **Read Azure now** button does,
   as the same identity, and then checks every accepted decision. It answers no review and changes no decision. A
   reading that fails comes again at its usual time.

## Alternatives considered

| Alternative | Benefits | Drawbacks | Reason not selected |
| --- | --- | --- | --- |
| A database | Many copies at once, searching, no 32 MB limit | Another service to pay for, secure and update; a schema to migrate | Too much for one copy and one small document |
| Azure Files, mounted as a folder | The program would only need a file | Container Apps mounts it with the storage account's key | The App holds no secret |
| An account key or an access link (SAS) | Simple to call | A stored secret that opens the account for whoever has it | The App holds no secret |
| The Azure SDK for storage | Maintained by Microsoft | A large dependency for reading and writing one blob | Two kinds of request are enough |
| A new blob for every save, or merging from Azure's older versions | A full history | More to clean up, and the question of which one counts stays | One blob and a check on its version answer it. Azure keeps older versions for a week, for undoing only |
| A private network address for the storage | Not reachable from the internet | Needs another kind of environment with a network, and costs more | Not in proportion for a development deployment; look again for production |
| A separate scheduled job that reads Azure | The appliance could sleep in between | A second program with access to the same records | Makes two writers the everyday case |

## Consequences

- Decisions and answers survive a restart and an update, when this is turned on.
- The deployment has four more items and one more role to look after, and the storage costs money. No amount was worked out.
- Turning `keep_records` off, or changing a setting the account is named after, deletes the records.
- The records name the resources of the estate. Whoever can read the container can read them, and whoever can write to it
  can change them unnoticed: they carry no signature.
- When the form of the records changes, an older version refuses them, so going back a version may need the records of
  that time.
- Terraform's Azure provider, going by its source code (4.81.0), reads the account's keys and keeps them in the state file.
  They are switched off, but the state file has to be kept private.
- The records are still one set for everybody. They are not separated by tenant or person.
- The timer makes requests to Azure without a person there, always as the managed identity.

## Validation

Up to 2026-12-26 this ran on one computer only. A decision kept in a file survived a restart, both of the program and of
the container image. Damaged records stopped the start-up. The storage part ran against a stand-in for Azure Storage, the
timer against recorded answers, and the Terraform settings in Terraform's own tests with a stand-in for Azure.

**Not verified:** anything on a deployment. That includes the managed identity's access to a real storage account, an
update with two copies at once, a timed reading of real Azure, the number of items Terraform plans on a running
deployment, and removing a deployment that keeps its records. The App's
[validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md) will hold the details.

## Rollback or revisit trigger

- **Switch it off:** save the decisions to files on the web page first. Then remove `keep_records` and `read_every_hours`,
  or the `CC_RECORDS_...` and `CC_READ_EVERY_HOURS` settings. With Terraform, this deletes the storage and the records.
- **Reopen this record** when more than one copy has to run, when the records come near 32 MB, when tenants or people
  must not see each other's records, or when the appliance goes to production.
