# Known limitations

This is the honest list of what this first slice does not do yet. It is a plain-words version of the "Known
limitations" section of
[VALIDATION.md](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md), which also records every
check that was run and every check that was not.

> **Not production software.** `GET /api/health` reports `"production": false`. Use the appliance on a trusted lab network only.

## Not built yet

- **Forwarding a person's own token to Azure (on-behalf-of).** A hosted run reads Azure as one shared managed
  identity, not as the person who asked. Passing a signed-in person's token through Azure MCP Server, so that Azure
  applies that person's own permissions, is not implemented; `/api/health` never reports `obo`
  ([decision record 0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md), decision 2.7).
- **A read-only file system in Azure.** The image is proved to start on a read-only file system, but the deployment
  code cannot ask Azure Container Apps for one: the Terraform provider it uses has no setting for it.
- **The appliance reachable from anywhere.** It can be opened to listed public addresses only, by design
  ([decision record 0009](decisions/0009-the-appliance-may-be-opened-to-listed-addresses.md)). When your address changes, the list has to be
  updated.
- **A private certificate authority for the hosted connection.** In the `http` mode the program ignores every proxy
  and certificate setting in its environment (`HTTPS_PROXY`, `SSL_CERT_FILE` and the like), so that its token can never
  be handed to a proxy. The price is that it trusts only the public certificate authorities it ships with: an Azure MCP
  Server behind a certificate from a company's own authority cannot be connected to yet. Azure Container Apps' own
  addresses use public certificates, so the planned deployment is not affected.
- **One reading of Azure at a time.** Since version 0.4.0, a second reading that starts while one is still
  going, started by a person or by the timer, answers `overloaded` at once, in every mode. (Version 0.3.0 waited five
  seconds, in the `http` mode only.)
- **Separate records for each tenant, user or session.** Everyone who can use an appliance shares one set of records, so a
  second tenant must not share it.
- **The cost-ceiling detector** and the `cost_estimate_attach` tool.
- **Live collectors** beyond the standard collection sequence.
- **A chat on the web page.** The page has none. In version 0.3.0 it also has only three ready-made rules; since
  version 0.4.0 the page has all fifteen rules, takes inventory files and saves reports
  ([Using the web page](using-the-web-page.md)).

## Kept records

*Since version 0.4.0. By default the records are still in memory only, and a restart empties them. You can
have them kept ([Configuration](configuration.md#keep-the-records-across-a-restart)). When you do:*

- **At most 32 MB.** Records that would be larger are not saved, and the page and `/api/health` say so. Records that are
  larger already stop the start-up. Large inventory files are what fills them.
- **An older version may refuse newer records.** When a newer version stores the records in another form, the older one
  does not start on them. It changes nothing; go back to the newer version.
- **Two copies at once during an update.** For a moment the old and the new program both run. Their records are put
  together, but when people changed the same decision or review in both, the change that was stored first stands and the
  other is dropped. The page says that it happened, not which change it was.
- **One file for one appliance.** Do not give two running programs the same `CC_RECORDS_FILE`. A change by another program
  is noticed by the file's time and size only.
- **No signature.** Whoever can write to the file or the storage container can change the records, and the program would
  not notice.
- **Turning them on or off starts again.** Turning `keep_records` on restarts the appliance with no records. Turning it
  off, or changing `environment`, `location`, `location_short` or `tenant_id`, deletes them
  ([Deploy to Azure](deploy-to-azure.md#keep-the-records-and-read-on-a-timer)).

## Known rough edges

- **An empty answer is stored as evidence in the `stdio` and `recorded` modes.** If Azure MCP Server answers a tool call
  with nothing at all (no data and no text), those two modes store an empty observation. An answer that says nothing is
  not really an observation. The `http` mode refuses it (`tool_error`); the other two were left as they are so that
  existing behaviour did not change unannounced, and should follow.

- **Retirements are read 730 days ahead** (180 days in version 0.3.0). A decision that asks for a longer window is
  `unknown` unless something is already broken: nothing has looked that far.
- **An approved decision that stays broken asks again.** After a person approves a review, the next check that is still
  broken opens a new one. A declined one is asked again only when something new breaks the rule. (In version 0.3.0 both
  ask again.)
- **A contradiction can stay open for a resource that is gone.** It closes when a later complete reading
  saw its resource group and not the resource. When the whole resource group was deleted, the program cannot tell that
  from a group it may not see, so the contradiction stays in the record. Taking the decision out of use closes it.
- **A reader of some resource groups never gets a full answer.** With Reader on a part of a subscription, no rule about that
  subscription is shown as fully checked, also when the decision is about those resource groups only.
- **A deleted resource is still listed after it is gone.** The rows of an uploaded file stay under **What it found** until
  the file runs out (seven days unless set otherwise). The rules stop counting them once a newer, complete list lacks
  them.
- **A rule accepts one-day-old information unless you say otherwise.** A rule that rests on an uploaded file is therefore
  "Not known" again after a day when it was made through a tool call without `maxAgeHours`. The web page starts such a
  rule at one week.
- **Long lists are cut.** A reading takes the first 100 open Advisor recommendations in each category, and stops asking for
  what is in the resource groups after 100 seconds. A list that was cut is marked incomplete, and a rule that would need
  the rest says "Not known".
- **A reason typed on the web page can be lost.** If your sign-in runs out before you send it, type it again.

## Not tested yet

- **Parts of what version 0.4.0 added.** On 2026-12-27 one deployment was updated with `keep_records` and
  `read_every_hours` on. It read Azure by itself in about 15 seconds, and what it had read was still in Azure Storage after a restart
  ([validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)). **Not verified there:** a
  decision surviving a restart (tried on one computer, with the records in a file), the timer coming round a second time,
  and how long a large subscription takes.
- **Parts of the web page on a deployment.** The page ran on one deployment, since removed. The owner
  signed in to version 0.3.0 there with the real Microsoft Entra and said it works
  ([validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)).
  **Not verified:** the larger page of version 0.4.0 behind the sign-in, and making a decision or answering a review there
  (all tried with made-up data on one computer only), and any browser other than Microsoft Edge.
- **The hosted run has been tried in one deployment.** On 2026-12-26 it read a real subscription with a managed
  identity (an identity Azure gives to a running resource, with no password or key), first from a script inside the
  container and then for the owner, signed in from their own computer: five tools answered, 18 rows, no errors
  ([validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)). **Not verified:**
  what the same run records when the Reader role is removed, and that a person who is not listed is refused a token.
- **Removing a deployment has been done once.** On 2026-12-27 `cleanup.ps1` removed the development deployment. Its first
  run stopped near the end, because Microsoft Entra refused one of two deletions made at the same moment; the second run finished
  and everything was confirmed gone ([validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)).
  The code now makes those deletions one after the other. **Not verified:** that change against the real Entra. An app
  registration that takes longer than a minute to appear in the directory's recycle bin would be reported gone and stay
  there for 30 days.
- **Microsoft Entra sign-in has run against one real tenant, once.** On 2026-10-26 the README's sandbox runbook
  ("Checking sign-in against a real tenant") was run in the owner's demo tenant. All seven calls answered as written, the
  start-up refusal and the role check worked, and a real version 2.0 token carried the expected `iss`, `aud`, `scp` and
  `roles` values ([the result](https://github.com/saulpatinojr/HCW-CloudCrawler_App/issues/8#issuecomment-6409098598),
  and the "Ran" entry in [VALIDATION.md](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)). Still not verified: HTTPS in front of the program
  (Container Apps or another ingress) behind a public host name; a token for a service (an application permission); a
  user who is not assigned when "Assignment required?" is on; an expired token; a token from another tenant; signing-key
  rotation; the `api://<app id>` form of the audience and the version 1.0 `iss` form (the valid token was version 2.0
  and carried the bare client id); and the `idtyp` claim, which the run did not report. Nothing outside the demo tenant
  was touched, so this says nothing about production.
- **The stdio host has not run against a live Azure MCP Server with a signed-in account.** The contract test starts the
  real 3.0.0 server and checks its tool list, but it makes no Azure call.
- **The recorded results are hand-written.** They were written from the 3.0.0 source with fictional values and have not
  been compared with a live capture.
- **The lab edition can be behind the newest engine.** The App has published six engine releases (the latest is
  `v0.4.0`) and three images (`v0.2.1`, `v0.3.0` and `v0.4.0`). The lab edition's
  code moves to the `v0.4.0` engine with its pull request
  [164](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/pull/164), but its newest published image, `v0.3.4`, still
  carries `0.1.1`; its [`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/UPSTREAM.md) says what it has now.

## Sign-in gaps

Sign-in is **off by default**, and that is a decision, not an oversight ([ADR 0004](decisions/0004-entra-token-validation-on-api-and-mcp.md)).
With it on, these gaps remain:

- No list of allowed client applications. Who can obtain a token is controlled in Entra with "Assignment required".
- Role checks are optional and coarse. With `CC_AUTH_REQUIRED_ROLES` empty (the default) any valid token for the tenant
  and audience can read, ingest, propose and evaluate. With roles listed, a token needs at least one of them in its
  `roles` claim, but that is one gate for the whole service, not a different permission per tool.
- Only the public Microsoft cloud is supported; sovereign clouds are not.
- No revocation: a stolen token works until it expires, as with any access token. No token binding, and no rate limit on
  failed sign-ins.
- A person's token proves consent, not attention: a service holding a person's token acts as that person.
- With sign-in off, the appliance refuses to start on any address except this machine's own, unless
  `CC_ALLOW_UNAUTHENTICATED_NON_LOOPBACK=true` is set on purpose. The container image listens on every interface and
  never sets that value, so `docker run` needs sign-in on or the explicit opt-out. Using the opt-out writes one warning
  line. The owner decided to build this on 2026-10-26 (ADR 0004, amendment).

## Terraform state and plan

The engine reads a Terraform state file (version 4) and the JSON of a plan (`terraform show -json`, format 1.x) as
evidence ([ADR 0005](decisions/0005-terraform-evidence-is-read-through-a-provider-type-table.md)). What it does not do:

- **It says only what Terraform says.** A property that Terraform's document does not carry, or carries as null or as
  something this version does not read, makes the detector answer `unknown` with the property named. The four private
  endpoint claims of the sample estate are `unknown` for this reason: a private endpoint is a separate Terraform
  resource, and whether its connection is approved is not in the document. A zone that is a blank string is treated
  the same way: not carried, so the zone claims answer `unknown`.
- **A plan is not what exists.** Verdicts from a plan are about what Terraform would build. A plan row never replaces
  a row from a Resource Graph export, an Azure MCP result or a state of the same resource, whichever came last (and
  when that observed row cannot be placed in a tag scope because its tags are not known, the answer is `unknown`, not the
  plan's, unless another observed row of the resource is in scope and decides it), and a verdict that rests on plans alone never closes an open contradiction as fixed (the plan still evaluates,
  and it can open one). A value that is only known after apply (a new resource's id, tags built from another resource) is not
  read, and the row says so: a claim about those tags is `unknown`, and a resource with no Azure id yet is named by its
  Terraform address. When a plan has no `resource_changes` and is read from `planned_values`, which marks nothing as
  unknown, its tags, identity and zones are always `unknown`.
- **A state is not what Azure holds.** It describes what Terraform last applied or refreshed. A resource changed by hand
  since, or created outside Terraform, is not in it, and a state row still replaces an earlier observed row of the same
  resource, as a later export would.
- **A resource the plan creates belongs to the subscription the caller declares.** The plan does not know it. Without
  a declared subscription (the evidence subject's `subscriptionId`), such a resource is outside any decision scoped by
  subscription. A tag selector (a claim's, or a decision scope's) cannot be applied to a row whose tags are not known:
  the claim answers `unknown` for the row.
- **Only the resources Terraform manages in that one document.** Another state file, or a resource created by hand, is
  not there. A cluster's node pools that live in another state file are not counted, and a node pool that cannot be
  placed on a cluster (its cluster is not known until apply) makes every cluster in the document answer `unknown` for
  zones.
- **Thirty-one azurerm resource types** become rows (the ones the wave-one detectors read; `azurerm_storage_account`,
  `azurerm_key_vault`, `azurerm_kubernetes_cluster` and so on), and a 32nd, `azurerm_kubernetes_cluster_node_pool`,
  joins its cluster. Another type, a data source, an object that is being destroyed and a provider other than
  hashicorp/azurerm (for example azapi) make no row; the evidence record's summary counts them by Terraform type name.
- **Sensitive values** are read from the markers Terraform writes. A state or plan from a Terraform that writes none
  cannot say what is sensitive; only the values the table names are ever copied, and the summary's `markersAbsent` says
  how many instances had no markers.
- **Not run against a real azurerm state.** The attribute names come from the azurerm documentation (3.117.1, 4.81.0 and
  5.11.0), and the structure of the two documents was checked with real Terraform 1.16.6 output of the built-in
  `terraform_data` resource, but nothing was produced by the azurerm provider itself: there is no Azure access in the
  authoring session. The fixtures are fictional.
- **The `terraform show -json` form of a state** (a `values` tree instead of `resources`) is refused with a message
  that points to `tf-plan` or to the state file.
- **Size.** A document is refused above 100 levels of nesting or 1,000,000 values, and above `CC_MAX_ROWS` rows and
  folded node pools together (the same setting as for a Resource Graph export). A number that is not finite, an integer
  of more than 4,300 digits or text with a lone surrogate is refused with `invalid_request`. These limits apply to the
  Terraform kinds. For the other kinds the HTTP door's JSON parser stops a document nested more than about 200 levels
  (`recursion limit exceeded`), but a caller of the engine that builds its own objects does not pass through it.

- **A rule can hold on a Terraform state file alone, and that says little.** The file lists what Terraform manages, not
  everything you have. A resource it does not list cannot break the rule. When Azure was read as well, a
  resource that only Azure lists makes the answer `unknown` where the rule needs its settings.

## What the detectors can see

- **Azure's own list gives only a name, a type and a region.** That is what a reading of Azure brings back for each
  resource. Rules about where things are, which types are allowed and how they are named work with it. A rule about a
  setting (tags, public access, private endpoints, zones, encryption and so on) needs an inventory file:
  [Add an inventory file](using-the-web-page.md#add-an-inventory-file).
- The detectors read what an Azure Resource Graph export carries. A property an export leaves out answers `unknown` with
  the property named, never a guessed verdict. Diagnostic settings, locks and sub-resource encryption state are not in
  an export, so claims about them stay `unknown`.
- A single virtual machine row answers `unknown` for zone redundancy, because redundancy belongs to a set of
  instances, and this slice has no set-level reader.
- The Azure observation detectors ignore tag selectors, because Advisor and policy records carry no tags.
- The caller class in each tool's metadata (`meta.caller`) is declared here and enforced by the website's orchestrator.
  This server only checks that a call for a person names an actor.

## What redaction does not promise

When a payload arrives, and when an error message is written to the log, the appliance replaces text that has a secret's
shape with `<redacted>`. The shapes it knows are a storage account key or shared access key (`AccountKey=`,
`SharedAccessKey=`), a shared access signature (`sig=`), a GitHub token (`ghp_`), a JSON web token (the `eyJ...` text
that sign-in tokens are made of), a private key header, and any value stored under a key name such as `password` or
`token`. It is not a general secret finder: a secret in a shape it does not know is stored as it arrived.

- **Only the header of a private key is replaced.** The key text that follows the header line is not.
- **Only text is scanned.** Field names (apart from the denied names such as `password`) and values that are not text,
  such as bytes, are stored as they arrived.
- **The third part of a JSON web token stays readable.** A token has three parts joined by dots. Redaction covers the
  first two and stops there, so the signature at the end of a normal token is not redacted. This has always been so, and
  the fix for [ticket #53](https://github.com/saulpatinojr/HCW-CloudCrawler_App/issues/53) did not change it.
- **A key value that runs straight into a token swallows the token's first part.** The values of `AccountKey=`,
  `SharedAccessKey=` and `sig=` take letters and digits, so `sig=<24 letters>eyJ...` has no break where the token
  starts: the value takes the first part, and the dot and the second part stay readable. This was so before the fix too.
- **Two secrets with nothing between them can be cut at a different place than before.** The case that has been seen
  is a token whose second part runs straight into a keyword, written like `<token>.<part>AccountKey=<value>` (the same
  with `SharedAccessKey=`, `sig=` and the private key header): the token takes everything up to the `=` (for the header,
  up to its space), so the key's value stays readable. The text before the fix behaved the same way unless a `ghp_`
  match happened to come first, so this is not new, and someone who controls the text in front of a secret can build it
  on purpose. The tests build random texts of this kind, count them (27 in 300,000 with the seed they use), and fail if
  the count rises above a stated ceiling or if anything else is lost. Those tests are samples, not a proof.
