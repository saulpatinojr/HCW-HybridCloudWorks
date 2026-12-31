# Agent Content API: connect Koda, check it, rotate and revoke

Koda is the owner's content agent, run by the Muse service. It drafts and
reviews posts for the series by calling the site's Agent Content API with one
key. This page is how to make that key, connect Muse, prove it works, and take
it away again. The reasons behind the design are in
[ADR 0037](../decisions/0037-agent-content-api.md).

Everything here happens on the Agents page's **Koda** tab:
<https://hybridcloudworks.com/admin/agents?tab=koda>. (Until 2026-11-26 the
key tabs were on the AI Engine page; the old links still land here.) You need the
`super_admin` role to make, change or revoke the key; an editor can see the
tab but the buttons say they are not theirs.

What the key can do, in plain words: everything the Drafts page can do (list,
read, create, edit, send to review, pull back a draft) and read the
published articles the public site shows. It cannot unpublish, change a
setting, read a secret or touch anything live. Each of those four groups is a
switch on the tab, so any of them can be turned off without touching the key.
Since [ADR 0050](../decisions/0050-agent-keys-schedule-and-publish.md) there
are also two switches for putting blog posts on the content calendar and
publishing them. They start off for every key, Koda's included; part 8 says
how to turn them on for Claude Publisher.

Until a key exists, every call to the API is refused and nothing is on.

## 1. Make the key and connect Muse

1. Open <https://hybridcloudworks.com/admin/agents?tab=koda>. The first
   card says **No key yet**.
2. Press **Generate key**. An amber box appears with the key, beginning
   `hcwk_`. This is the only time it is shown. Press **Copy key**.
3. In Muse, add a custom connector. There is no public address for that
   form: Muse opens it from its own custom-connector flow, which generates a
   connect link for you (the proposal of 2026-10-31 describes it that way),
   so start it from inside Muse. The **Connect Muse** card on the
   tab lists every value the form asks for; the ones that matter are:
   - Provider host: `api-azure.hybridcloudworks.com`
   - Base URL: `https://api-azure.hybridcloudworks.com/api/agent-content/v1`
   - Authentication: API key. The site reads it from the `Authorization`
     header as `Bearer <key>` or as the bare key, or from an `X-API-Key`
     (or `X-Agent-Key`) header, so whichever shape the connector form
     offers works. It never reads a key from the address.
4. Paste the key into Muse's secure field. Never paste it into chat, a note
   or a ticket.
5. Back on the tab, press **I have pasted it, hide the key**. The box closes
   and the key cannot be shown again.
6. Let Muse make its first call, `GET …/agent-content/v1/status`. A good
   answer is `200` with `"agent": "koda"` and a `capabilities` list.
   - `401` means the key was pasted wrong or has been revoked. Rotate it
     (part 3) and paste the new one.
   - `403` means the switch for that call is off on the tab.
   - `429` means more than 120 calls in a minute; the answer carries a
     `Retry-After` header with the seconds to wait.
7. The `200` answer in step 6 is the proof the connection works end-to-end.
   The card's **Last used** is a best-effort stamp, written at most once
   every five minutes, and the tab does not refresh itself: reload the page
   a few minutes after the call to see it move.

If Muse will not accept `api-azure.hybridcloudworks.com` as the host and
insists on `hybridcloudworks.com`, stop here and say so: the API does not
answer on the apex host today, and putting it there is a Cloudflare change
recorded as an open point in the ADR, not a setting on this tab.

## 2. Check it from your own machine (optional)

These prove the same thing without Muse. All are **PowerShell**; open a new
PowerShell window for them and close it when you are done, because a
plaintext string in a running shell cannot be reliably wiped. The first line
asks for the key and keeps it out of your shell history; it is never printed,
and the unmanaged copy it decodes from is zeroed and freed straight away.

```powershell
$key = Read-Host 'Paste the Koda key' -AsSecureString; $ptr = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($key); try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringUni($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($ptr) }
```

```powershell
Invoke-RestMethod -Uri 'https://api-azure.hybridcloudworks.com/api/agent-content/v1/status' -Headers @{ Authorization = "Bearer $plain" } | ConvertTo-Json -Depth 4
```

A good result prints `ok: True`, `agent: koda`, the capabilities that are on,
and the limits. Then, with no key at all:

```powershell
try { Invoke-RestMethod -Uri 'https://api-azure.hybridcloudworks.com/api/agent-content/v1/status' } catch { $_.Exception.Response.StatusCode.value__ }
```

A good result prints `401`. Anything else means the API is not guarding the
route, which would be a defect to raise at once.

When you are done, drop the variables and close the window:

```powershell
Remove-Variable plain, key, ptr
```

## 3. Rotate the key

Rotate when Muse's handling of the key is in doubt, when someone who could
see the screen during step 2 of part 1 should not have, or on the schedule in
the [credential rotation schedule](../security/credential-rotation-schedule.md).

1. On the tab, press **Rotate key** and confirm. A new key is shown once; the
   old one stops working on its very next request. Copy the new key.
2. In Muse, open the connector and replace the key in its secure field.
3. Press **I have pasted it, hide the key** on the tab.
4. Have Muse call `status` again; **Last used** moves. Until it does, Koda is
   getting `401` and is not working.

Rotating keeps the switches as they were and the record of who first made
the key.

## 4. Switch off part of what Koda may do

On the **Switches** card, turn a switch off. The change applies to
Koda's next call: any endpoint in that group answers `403` with a sentence
naming the switch. Turn it back on the same way. Both are written to the
audit log. The first four switches are the agent API's own; the five below
them (Pipeline, Enhanced, Second Brain, Spotlight, Platform) are the admin
sections of part 7, and turning one off closes every admin route under it.
The image upload route is listed under Pipeline and Spotlight both, but which
switch opens it depends on the storage container asked for: article images
(`content`, `blogs`, `covers`) follow Pipeline, certification and speaker-event
images follow Spotlight, and any other container answers `403`. There is no
delete switch: the key has no delete route at all.

The [Health page](https://hybridcloudworks.com/admin/health) shows the same key
on its **Content agent (Koda)** card: whether a key exists and is active, when
it was last used and rotated, which switches are off, and the refusals of the
last day by reason. That count is of logged refusals only: the content-free
audit rows the API writes when a call presented a value shaped like a site key
and was refused. A call with no key, or with a value of another shape, is
refused without a row (see "Refused calls" below), so a zero on the card does
not mean no call was refused. The card says when it could not look (the key record or the audit
rows could not be read) instead of showing "none" or a zero. The **Content
agent** probe on its Checks tab gives the same verdict, and the five-minute
pulse records it. The verdict is one of the Health page's five words. It says
**Healthy** only for a key that can be used and is not being refused. With no
key yet, or a revoked key that nothing is calling, it says **Unknown**: there
is nothing to judge, and that is not a fault. A revoked key that is still
being called says **Degraded**, because a stale copy of it is in use, and so
do refusals with an active key. The card counts refusals through the two fields the audit
container indexes (`action` and `timestamp`, written on every denial row since
this card existed), so refusals logged before that change are not in its
count; the rows themselves are unchanged and still carry `kind` and `at`.

## 5. Revoke the key

1. Press **Revoke key** and confirm. Koda's next request is refused with
   `401`. Nothing Koda already wrote is changed; its drafts stay on the
   Drafts page.
2. To reconnect later, press **Generate key** and follow part 1 again.

## 6. Where to look when something is wrong

- **The Drafts page** (<https://hybridcloudworks.com/admin/drafts>): drafts
  Koda wrote show `koda (agent)` as their author.
- **Refused calls:** every call that presented a value shaped like a site
  key (`hcwk_` followed by 40 to 64 letters, digits, `-` or `_`) and was
  refused is a row in the `admin_audit_logs` container with
  `kind: "agent-content-denial"` (also written as `action`, the field the
  container indexes, with the time as both `at` and `timestamp`) and a
  `reason` (`no-key`, `wrong-key`,
  `revoked-key`, `capability-off`, `rate-limited`). A call with no key, or
  with a value of any other shape in those headers (`hcwk_bad` included), is
  refused without a row, so internet scanners do not fill the log. The key
  itself is never in a row. Many 401s with no rows means the site never saw a
  value shaped like a key: the connector sends it somewhere the site does not
  read (the address, or a header other than `Authorization`, `X-API-Key` and
  `X-Agent-Key`), or the value in the header is not the whole key (cut short,
  or wrapped in quotes), or a non-empty `Authorization` holds something else
  (a stale token, for example), which is read instead of a good `X-API-Key`
  beside it. Check the header name and the value before moving or rotating
  the key. Part 2's command sends the value you paste at its prompt as
  `Authorization: Bearer`, so a `200` there proves that pasted value is the
  current key. It does not prove Muse holds the same value or sends it the
  same way, so compare Muse's header name and value with it next; the
  command cannot show what Muse sent.
- **Key events:** rows with `action` `agent_content_key_generated`,
  `agent_content_key_rotated`, `agent_content_capabilities_changed` or
  `agent_content_key_revoked`, each with the key's first characters and who
  did it.
- **The contract:** every route and what it answers is in
  `.azure/api-surface.json`, sections `agentContentApi` and
  `adminAgentContent`.

## 7. What Koda may do in the admin

Since 2026-11-01 ([ADR 0038](../decisions/0038-koda-admin-access.md)) the same
key also works on the admin routes under `/api/` that the five section
switches open. Koda calls them exactly as the admin pages do, with the key in
place of a sign-in, and the site treats it as `koda (agent)` with an editor's
rights (a publisher's in the Doc Vault, and as you in the Second Brain). The
rules that hold on every one of them:

- **Nothing can be deleted.** A `DELETE` is refused everywhere (the agent
  API's own draft delete is gone too), and the routes that delete or trash by
  `POST` are not open.
- **Nothing can be published, scheduled or unpublished.** Those routes are not
  open, nor are the routes that unpublish as a side effect (request
  inspection, reset review state, the Listen & Learn episode review). The
  routes that could reach publishing through their body are limited: a status
  change may go to `approved`, `editing`, `forge_ready` or `rejected`; a job
  may be `forge-article`, `forge-from-url`, `batch-inspect`,
  `sync-blog-source` or `generate-listen-and-learn`; a new content item may
  not be created already `published` (or one of the older `published_blog`,
  `published_news`, `published_both` spellings) or `archived`; a book or
  chapter may be restored but not archived.
- **No secret or credential can be read, and no setting can be changed**
  (settings are read-only: where the editor needs them, and Platform
  Settings since 2026-11-10), and no section the owner did not name is open:
  Forge Studio, AI Engine, Image Prompts, the Amplify section, admins and the
  lab agent registry answer `403`.
- **Every refusal is logged**: an `admin_audit_logs` row of kind
  `agent-content-denial` with `surface: "admin"`, the method, the route as
  the list spells it (`cms/drafts/{id}`, never the id itself; `unlisted` for
  a route not on the list) and a reason (`route-not-allowed`, `section-off`,
  `role`, `body-not-allowed`, `body-unreadable`, `user-only-route`, or the
  key's own `wrong-key`, `revoked-key`, `rate-limited`), never the key or
  the body.

The full list, as the API reports it, is on the tab under **Admin routes**
and in `GET …/agent-content/v1/status` as `adminAccess`. In
short, by switch:

| Switch | Pages | Koda may | Koda may not |
|---|---|---|---|
| Pipeline | Review queue, Editor and Live pages; New content and Drafts, which the menu has under Creative; the pieces on Frameworks, Coder Corner and Blogs | List and read content, versions and drafts; create and edit drafts and articles; save the editor; reorder images; move content between review states; generate article drafts, hero and preview images and captions; enqueue the producing jobs and read job state; read the queue, publish board, decision centre and dashboard; read settings, taxonomy and the image gallery; upload images | Publish, schedule, unpublish, set a slug, rehost images, delete anything |
| Enhanced | Listen & Learn and Labs; the sources on Blogs, which the menu has under Creative | Read, create and edit Listen & Learn books and chapters, estimate and regenerate, restore an archived book or chapter; read the lab estate, a lab job, the starts and the Coder automation; read, create and edit blog sources (the pieces on Frameworks, Coder Corner and Blogs are content, so the Pipeline switch covers them) | Archive or delete books, chapters or versions; publish or withdraw an episode; launch or cancel lab jobs; change lab agents; read the Coder token; delete a blog |
| Second Brain | Second Brain | Read status, notes, history, graph and context; search and ask; create and edit notes and collections; draft from a note, acting as you | Reindex; the desktop sync routes |
| Spotlight | Speaking, Certifications, Ambassador, Doc vault | Read talks and upsert one; read, create and edit certifications; read, create and edit applications and evidence, import evidence, read sources, files, programs and readiness; in the Doc Vault read, create, upload, edit, untrash and restore a version | Delete a talk, a certification, an application, evidence or a document; create or edit a program |
| Platform | Platform settings, Health, Integrations, Cost, Search insights, and the alerting around them | Read the health probe results and the ops snapshot (which carries the workflow alerts, the digest and the AI readiness, as the Telegram bot's `/status`, `/alerts`, `/digest` and `/ai` do); read the alerts sent to your phone (`cms/alerts/recent`) and the calendar alerts; acknowledge, resolve or reopen a workflow alert (the bot's `/ack` and `/resolve`); read job states and the review queue (the bot's `/queue`); read the integration status and the StreamYard status and run a connection test; read the Cost page; read Search Insights and queue a run (a fresh read of Google Search Console); read Platform Settings and their history | Change a probe result, an integration setting, the cost ledger or any Platform Setting; send an alert to your phone again; read secrets or credentials; delete anything |

The Platform row was widened on 2026-11-10 at the owner's request ("make
sure Koda has access to this and any alerting, all platform items, the
Telegram bot queue"). Pipeline also gained one job type for the same reason:
`fetch-rss-feeds`, the bot's `/rss`. What the bot can do and Koda cannot is
`/approve`, which publishes. The decision and its limits are in
[ADR 0038](../decisions/0038-koda-admin-access.md), amendment of 2026-11-10.

To take a section away, turn its switch off on the tab; to give Koda a route
that is not listed, or to let it publish, change the table in
`functions/src/lib/agent-content/admin-access.js` through a pull request.

## 8. Claude Publisher's key: a second agent key

The site can hold more than one agent key. Each has its own record (one
`admin_config` document holding a hash of the key, never the key), its own
switches, its own tab on the Agents page, its own limit of 120 calls a minute
and its own audit rows. The list of keys is
[`functions/src/lib/agent-content/agent-keys.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/agent-keys.js).
Koda's key is the first and works exactly as the parts above say.

The second key is **Claude Publisher**'s (shown as "Claude" until
2026-11-26; its id is still `claude`). Claude Publisher is a draft creator: it writes and edits
drafts on the Drafts page through the agent API. It cannot delete or
unpublish, whatever its switches say, because no route it can reach does. It
can put blog posts on the content calendar and publish them only once you turn
those two switches on (see "Let Claude schedule and publish" below).

Its tab is <https://hybridcloudworks.com/admin/agents?tab=claude>. It is the
same tab as Koda's, over Claude's own record, so parts 1, 3, 4 and 5 work the
same way there, with these differences:

- **No key exists until you make one.** The tab says **No key yet** until you
  press **Generate key**.
- **Only the draft switches start on.** A new Claude key starts with
  **Read drafts** (`drafts.read`) and **Create and edit drafts**
  (`drafts.write`) on, and every other switch off: sending to review, the
  published reads and all five admin sections. That is all the agent API's
  draft routes need (`GET` and `POST drafts`, `POST drafts/from-markdown`,
  `GET` and `PUT drafts/{id}`). The **Pipeline** admin switch is left off on
  purpose: it opens the admin routes of the whole Pipeline, including moving
  content between review states and starting jobs, which a draft creator
  does not need. Turn on more only if Claude needs it.
- **Where the key goes.** The key is shown once. Copy it and paste it into the
  secure field for the API key in Claude's **Add custom connector** dialog
  (steps below); never into chat. The site keeps only its hash.
- **Claude connects through the MCP route, not the v1 base URL.** Claude's
  custom connectors speak the Model Context Protocol (MCP), so since
  [ADR 0049](../decisions/0049-agent-content-mcp-route.md) the site answers it
  at `https://api-azure.hybridcloudworks.com/api/agent-content/mcp`. It is the
  same API with the same key, switches, limit and audit rows: each tool calls
  the v1 route of the same name. Koda keeps using the v1 base URL; nothing
  about Koda's key or Muse's connector changes.
- **The first test** is asking Claude to call the `get_status` tool; a good
  answer has `"agent": "claude"`.
- **Drafts Claude writes** carry `claude (agent)` as their author.

### Add Claude Publisher to Claude as a custom connector

You need the super_admin role on the site, and a Claude plan that lets you
add custom connectors (Claude's own page:
[Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/add-unlisted)).

1. Open <https://hybridcloudworks.com/admin/agents?tab=claude> and press
   **Generate key**. Keep the tab open: the key is shown once.
2. In Claude, open **Settings**, then **Connectors**, and choose to add a
   custom connector.
3. For the name, type `HybridCloudWorks (Claude Publisher)` (any name works).
   For the remote MCP server URL, paste
   `https://api-azure.hybridcloudworks.com/api/agent-content/mcp`.
4. For the sign-in, choose **API key**, paste the key from step 1, and send it
   as the `x-api-key` header. (`authorization` with the value `Bearer `
   followed by the key works too.) Save the connector.
5. Back on the tab, press **I have pasted it** so the key leaves the screen.
6. In a new Claude chat, ask Claude to call `get_status` on the HybridCloudWorks
   connector. A good answer names `claude` as the agent and lists
   **Read drafts** and **Create and edit drafts**. If Claude says the key was
   refused, the key was pasted wrong: rotate it on the tab and paste the new
   one. If a tool says a switch is off, turn that switch on here.
7. Within a few minutes, **Last used** on the tab shows the call.

The tools Claude sees follow the switches on the tab: with only the two draft
switches on, it sees `get_status`, `list_drafts`, `get_draft`, `create_draft`,
`create_draft_from_markdown` and `save_draft`. **Send to review and back**
adds `send_to_review` and `back_to_drafts`, and **Read published posts** adds
`list_published` and `get_published`. Every key also sees `get_writing_guide`
(how to write for the site), and **Read drafts** adds `check_readiness`. **Put
posts on the content calendar** adds `list_calendar`, `schedule_post` and
`unschedule_post`, and **Publish posts** adds `publish_post`. **Send captures
to the Second Brain** adds `send_capture` and `get_capture_status` (see
"Captures for the Second Brain" below). There is no tool that deletes or
unpublishes.

### Let Claude schedule and publish

[ADR 0050](../decisions/0050-agent-keys-schedule-and-publish.md) has the
reasons. Both switches start off.

1. Open <https://hybridcloudworks.com/admin/agents?tab=claude>.
2. Turn on **Put posts on the content calendar** to let Claude read the
   calendar and set or clear a blog post's publish date. The fifteen-minute
   timer publishes a scheduled post through the full pipeline, so you can
   still move it or take it off the Calendar before then.
3. Turn on **Publish posts** only if you want Claude to publish a post at once
   when you ask. Leave it off to have every post wait on the calendar.
4. In Claude, start a new chat so the connector lists the new tools, and ask it
   to call `list_calendar`.

What holds whatever the switches say, from
`functions/src/lib/agent-content/publishing.js`:

- Only a blog post, never an interview.
- Only from In Review, Approved or Forge ready, so a draft goes to review
  first. **Send to review and back** is its own switch.
- Never a live page: nothing here republishes, unpublishes or changes what is
  live.
- The quality and image checks the publish pipeline runs are read first. A
  post that would fail is refused with both reports, and its status is left as
  it was. `check_readiness` shows the same reports without writing anything.
- The Deep review is read too (ADR 0051,
  `functions/src/lib/content/deep-review/model.js`): a review whose verdict is
  `CHANGES_REQUIRED`, one that failed, or one still running stops the publish,
  and the refusal carries its state as `deepReview`. A post with no Deep
  review is not stopped by it; the owner decides when a draft needs one.
- The publish itself is the pipeline the Publish button and the timer use,
  with no way to skip a check. Posts and their version history say
  `claude (agent)`.

**The cover image.** The image check needs a cover image made in the Editor.
The fields Claude writes cannot set it, so open the post in the Editor and set
the cover before asking Claude to schedule or publish. `check_readiness` says
when it is missing.

**The writing guide** (`get_writing_guide`,
`functions/src/lib/agent-content/writing-guide.js`) is your voice and layout
rules for Claude: first person, a teacher who has run these systems, a
different layout each post (whiteboard lesson, field guide, build log,
showdown, myth buster, exam cram, by the numbers, war story), the content
blocks with their exact syntax, and the word, heading and block limits and
banned phrases read from the code that enforces them. Change it in that file;
the next deploy serves the new version.

Your own `voice.md`, `tone.md` and `content-guidelines.md`, when they are in use,
come at the end of the guide and take the place of the built-in voice. Change them
in Admin > Forge Studio > Voice & profile; no deploy is needed. The answer names the
version of each. See [Writing guidelines](../content/writing-guidelines.md). Every
key you have made can read them.

**If Claude cannot reach the route at all** (it reports a network error or a
403 page that is not the site's JSON), Cloudflare may be challenging Claude's
servers before the request reaches the site. Claude's own page on this is
[Authentication for connectors](https://claude.com/docs/connectors/building/authentication).
Look at Cloudflare's **Security → Events** for `api-azure` at the time of the
test; Claude Network Guy or the
[Cloudflare page](https://hybridcloudworks.com/admin/cloudflare) can read them.
Muse's calls reach the same host the same way.

A refusal of a key that matched no record (a wrong, revoked or missing key)
cannot say which key it was meant to be, so its audit row names the first
key, `koda`, as it always has; once a key matches, its rows name it. A key
that matched two records at once is refused the same way, with the reason
`ambiguous-key`; it should never happen, because every key is 32 random
bytes.

The [Health page](https://hybridcloudworks.com/admin/health) shows one
**Content agent** card per key, each with that key's own state, switches and
refusals of the last day. Refusals of a key that matched no record count on
Koda's card, for the reason above.

The admin route behind both tabs is `/api/cms/agent-content/key`; Claude's tab
adds `?agent=claude`, and any agent id that is not on the list is refused with
`400`. The roles are the same for every key: an editor reads, a super_admin
makes, switches, rotates and revokes.

Each key has its own row on the
[Credentials tab](https://hybridcloudworks.com/admin/integrations?tab=credentials)
(`agent-key-koda`, `agent-key-claude`, `agent-key-claude-network` and
`agent-key-hermes`) with the 180-day reminder, and its own
box on the **Agent keys** card under
[Integrations → Services → Site platform](https://hybridcloudworks.com/admin/integrations?tab=services&group=platform).

## 9. Claude Network Guy's key: a third agent key

The third key is **Claude Network Guy**'s (id `claude-network`). It
administers the site's Cloudflare zone through the Cloudflare admin routes
(`/api/cms/cloudflare/`), not the Drafts routes. Its tab is
<https://hybridcloudworks.com/admin/agents?tab=claude-network>, the same tab
as the others over its own record, so parts 1, 3, 4 and 5 work the same way
there.

- **Only reading starts on.** A new key has **Cloudflare: read** on and
  every other switch off. Each kind of change is its own switch: **change
  zone settings and purge the cache**, **add and edit DNS records**, and
  **edit rules**. Turn on only what a task needs.
- **What it can never do, whatever its switches say:** delete anything,
  remove a rule from a phase (it may add and change rules only), change the
  site's own address (the apex and `www`), or change a DNS record or rule
  phase Terraform manages. The list and the reasons are in the
  [Cloudflare admin runbook](cloudflare-admin.md#what-is-refused-and-why).
- **Every change it makes** writes an audit row and sends a Telegram message
  naming the setting, record or rule phase.
- **The first test call** is `GET …/api/cms/cloudflare/status`; a good
  answer has `"configured": true` once the site's Cloudflare token is set.
- **The four Cloudflare switches start off for Koda and Claude Publisher
  too.** They are on the shared list, so they appear on every key's tab, but
  a key whose record never stored them reads them as off. Koda's key, which
  used to read any unstored switch as on, now starts with the nine switches
  that existed before (ADR 0047).

Making the site's Cloudflare token and giving the key to a Claude session
are in the [Cloudflare admin runbook](cloudflare-admin.md), parts 2 and 3.

## 10. Hermes's key: a fourth agent key

The fourth key is **Hermes**'s (id `hermes`, added in
[#2149](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2149)).
Hermes is a drafting agent the owner runs on their own computer. Its tab is
<https://hybridcloudworks.com/admin/agents?tab=hermes>, the same tab as the
others over its own record, so parts 1, 3, 4 and 5 work the same way there.
It never shares Koda's or Claude Publisher's key.

- **No key exists until you make one.** The tab says **No key yet** until
  you press **Generate key**.
- **Four switches start on, and only four.** **Read drafts**
  (`drafts.read`), **Create and edit drafts** (`drafts.write`), **Send to
  review and back** (`drafts.review`) and **Read published posts**
  (`published.read`). The five admin sections (Pipeline, Enhanced, Second
  Brain, Spotlight, Platform) and the four Cloudflare switches start off.
  This is Hermes's own starting list, not Koda's nine.
- **What that opens:** the agent API's draft routes (list, read, create,
  create from markdown, save), sending a draft to review and back, and the
  published reads. Every admin route is refused with `403`.
- **What it can never do, whatever its switches say:** publish, schedule or
  delete, because no route an agent key can reach does.
- **The first test call** is the same `GET …/agent-content/v1/status`; a
  good answer has `"agent": "hermes"` and exactly those four capabilities.
- **Drafts Hermes writes** carry `hermes (agent)` as their author.

Its credential register row is `agent-key-hermes`, with the 180-day reminder.

## 11. Captures for the Second Brain (any key)

Since [#2476](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2476)
(Part A, slice one, step 1) an agent key can hand the Second Brain (your
private notes) one thing to consider: an idea you said, a saved web address
or a short note. That is a *capture*. The switch is **Send captures to the
Second Brain**, on each key's tab on the
[Agents page](https://hybridcloudworks.com/admin/agents). It starts **off**
for every key, Koda's included.

**Before you turn it on,** open [Second Brain](https://hybridcloudworks.com/admin/second-brain)
and press **Captures**. When the view says the server for it is not deployed
yet, leave the switch off until the next server deploy: without that view you
cannot see what is held or dropped. A capture that becomes a note shows in your
Second Brain Inbox like any other note. A held or dropped one shows only in the
captures window. Nothing in the portal deletes a capture yet, and every capture
is included in the site's backups.

What the switch opens, and what it does not:

- `POST …/agent-content/v1/brain/candidates` stores one capture and answers a
  **receipt id**. It needs `text`, `sourceId` (where it came from, such as a
  message id) and `authorship` (whose words the text is: `owner-words`,
  `lightly-cleaned` or `ai-written`). There is no default for `authorship`: a
  capture without it is refused with a 400, so text an agent wrote is never
  kept as yours by accident. It may also carry `kind` (`idea`, `saved-url` or
  `note`), `url`, `capturedAt` and `notForBrain`. Any other field is refused,
  so a key cannot set a tag or name a note.
- **A retry is stored once.** The same key, `sourceId` and text always answer
  the same receipt, with `duplicate: true`, and change nothing, even when the
  `url`, `kind` or `authorship` is different this time. To correct one of
  those, send the capture with a new `sourceId`.
- `GET …/agent-content/v1/brain/candidates/{receiptId}` says where that
  capture stands: `received`, `admitted`, `proposed` or `dropped`, and a short
  reason. It never shows a note, a tag or any text from the brain, and a key
  can read back only the receipts it was given.
- The key **cannot** read your notes, search them, write a note, set a tag or
  publish. The only storage these routes reach can create and read captures
  and nothing else (`functions/src/lib/brain-capture/candidate-store.js`).
- **"Not for the brain": the flag is the reliable way to say it.** A capture
  sent with `notForBrain: true` is answered and never stored. As a safety net
  the site also reads the text for phrases such as "not for the brain", "isn't
  for my second brain", "don't save this to the brain" and "keep this out of
  the brain", and stores nothing when it finds one. It knows a list of English
  phrases, not every way of saying it, so an agent must set the flag and not
  count on the words.
- **Its own limit:** 60 captures an hour per key, on top of the key's
  per-minute limit.
- Both routes answer 404 while the Second Brain is not switched on for the
  site (the `BRAIN_ENABLED` setting and the owner ids on the function app).

**What happens to a capture after it is stored** (steps 2 and 3 of #2476).
The intake route writes one job for it on the site's job queue
(`platform-jobs`), and the *router* (the job that decides) runs it a moment
later, never inside the key's own request. The router:

1. **Stops if you paused it.** The kill switch is one record in the Second
   Brain's store, `capture-router`, with `paused: true`. While it is paused
   every new capture is stored and stays `received`. Switching it back on does
   not route those by itself: see *A capture that stays `received`* below.
   The pause button is in the captures window, described below.
2. **Reads the words against the controlled tags.** These are the vault's 14
   topic tags (`TOPIC_TAGS`, listed on the
   [vault convention](../standards/vault-convention.md#tags)); the router never
   invents a tag. Each tag has a short table of words, matched as whole words
   only. Two forms of one word ("agent", "agents") and two names of one thing
   ("Kubernetes", "K8s") count once
   (`functions/src/lib/brain-capture/tag-registry.js`). A saved link's address
   is read too, without its ending, so `claude.ai` is not read as "AI".
   With **Read saved pages** switched on (it is off until you do that, in the
   captures window), a saved link that is too weak on its own words gets a
   second look: the router opens the page and searches its title and short
   description too. It asks over `https` only, never a private address, waits at
   most ten seconds, and uses no AI and no reading service. It reads the first
   512 KB of the page and then hangs up, so a title further down than that is
   missed. Nothing from the page is written into the note, except that its words
   can lead to a tag or be offered as a new area. A page that cannot be read changes nothing: the link
   is decided on its own words. The website you saved sees a request from this
   site for the full address, so a one-time link (a sign-in or confirm link)
   would be used up; do not send those. It also means that, with this switch
   on, any key that may send captures can make this server fetch any public
   `https` page. The request carries no sign-in and no cookie, the key never
   sees what the page said, and the limit of captures per hour applies. A
   capture decided this way has `capture-rules-1-page` as its rule
   (`functions/src/lib/brain-capture/page-words.js`).
3. **Applies your three outcomes:**
   - two or more different words for one tag: **admitted**, written live as a
     private Inbox note through the Second Brain's own code, so sync, search,
     the map and Obsidian see it like any other note;
   - only one word for a tag (middle confidence): **proposed**, held outside
     the notes with the tag it might have. Middle confidence never admits;
   - real text that no tag fits: **proposed** as a possible new area, with its
     most frequent words;
   - fewer than three words: **dropped**, with its reason. Its text is kept so
     it can be rescued; a rescued capture is held as proposed, never admitted
     straight away, until you make it a note yourself. How long dropped captures are kept is still your decision
     (#2476); nothing deletes them yet.
4. **Adds repeats to the note that exists, never a second note.** Only a
   capture strong enough to be admitted by itself is ever added to a note. A
   later one from the same key and `sourceId` goes under a dated heading that
   says whose words it is; the same words from another source add one "Seen
   again" line. When those words alone are too weak to be admitted, as in "Saved
   for later", the address must be the same too, so two different links never
   share a note. A weak repeat is held beside the note instead. A note you archived, or one too full to take
   the capture whole, is not written to: the capture is held for you
   (`held-for-owner`). If two captures with the same words arrive together,
   the second waits until the first note exists. If the first one's job died,
   the second takes its place after 30 minutes.

Every admitted note says where it came from in its properties
(`properties.capture`): the inlet (which key), the kind, when it was
captured, whose words the text is, the rule that admitted it and the words
that led to each tag, and the receipt of every capture in it. Text a key
marked `ai-written` starts with a line saying so, and the note is marked as
holding AI text for good. The draft writer refuses such a note when you tick it
on the Drafts page, because it gives your notes to the model as your own words.

**Limits.** The router makes no AI call, so it costs nothing beyond database
work. It routes at most 240 captures an hour across all keys; over that, a
capture waits and is tried again by the job sweeper (the timer that restarts
waiting jobs, `PLATFORM_JOB_SWEEPER`, when it is switched on). A run that
fails is tried again up to three times in all: at once the first time, then by
the job sweeper.

**A capture that stays `received`.** This happens when the router was paused,
when all three tries failed, or when a job was lost. The text is safe, but
nothing routes it on its own. Press **Route again** beside it in the captures
window. The key can also do it by sending the same capture again (same
`sourceId` and text): half an hour or more after it was first stored, that
starts its routing again and counts as one of the key's captures for the hour.

**The captures window** (step 4 of #2476). Open
[Second Brain](https://hybridcloudworks.com/admin/second-brain) and press
**Captures**. Only you can open it: it uses the same check as the rest of the
Second Brain, and no agent key can call it, whatever its switches say.
From top to bottom it shows:

- **Router:** whether it is running or paused, with a **Pause** or **Resume**
  button, and the **Read saved pages** switch described above (shown once the
  server that has it is deployed). Between them is one line on the last 30
  days: how many captures were decided and what share became notes (the *admission rate*), beside the same
  share for the 30 days before. When the two move apart, the router is letting
  in more or less than it used to. The days are counted from when a capture
  came in, and one that nothing decided yet is left out of the share. A capture
  you made a note yourself counts as decided and not as admitted, because the
  router had held it; the line says how many there were.
- **Waiting:** captures nothing has decided, shown only when there are any.
  **Route again** gives the router one more job for that capture. Pressing it
  twice within two minutes makes one job. It is refused while the router is
  paused, because the job would do nothing, so resume first.
- **Recently admitted:** captures that became notes, each with a button that
  opens its note.
- **Proposed areas:** captures that are held. **Make this a note** turns one
  into a private note in your Inbox:
  1. Press it. A list of your topic tags opens, with the ones the router
     suggested ticked.
  2. Tick up to five, or none. Only tags you already have are listed; this
     never makes a new one.
  3. Press **Save the note**. The capture moves to *Recently admitted*, with a
     button that opens its note.

  If a note has the same words already (and the same link, for a saved link),
  the capture is added to that note instead, and that note keeps its own tags. An archived or full note is left
  alone and the capture gets a note of its own. A second press changes nothing.
  It makes no AI call and works while the router is paused. To undo it, archive
  the note on the Second Brain page. If you do not see the button, the server
  for it is not deployed yet.
- **Dropped:** captures with too little in them. **Rescue** moves one to
  *Proposed areas*, where you can make it a note.

Each list shows the newest ten. Each capture says when it came, which key sent
it, whose words it is, the reason in plain words, and its tags with the words
that led to them. A long text is cut in the list; the whole of it is stored.
Every press that changes something writes a row to the audit log. The row names
the switch or the capture's receipt id and never holds the capture's text. The
code is `functions/src/lib/brain-capture/window.js`, `make-note.js` beside it, and
`frontend/src/pages/admin/brain/CapturesPanel.jsx`.

**In the news** (step 5 of #2476) is the last part of the captures window. It
counts and does nothing else: no note, tag or draft is made from it, no AI is
called and no message is sent.

- **What is counted.** The site reads its RSS feeds (the lists of new articles
  that other sites publish) every two hours. When a run is done, each item it
  saw for the first time is matched against the same 14 tags and the same table
  of words the router uses, whole words only, in its title and the start of its
  summary. One word is enough here. An item is counted once, on the day it was
  published. Pages read by the blog scraper instead of a feed are not counted.
- **What is stored.** One small record per matched item, in the Second Brain's
  private store: the site's name, the day, the tags, and two fingerprints (codes
  made from the address and the title that cannot be turned back into them). No
  title, text or address. If the count fails, the run writes one line to the log
  and the feeds are not affected.
- **What you see.** For each tag, the stories and sites of the last 14 days, the
  busiest first, and the links you saved. The same title on two sites is one
  story. The same story under two different titles is two. A site is the name in
  the address, so `blog.example.com` and `www.example.com` are two sites.
- **New areas that would have become a tag.** Your two rules, worked out from
  the captures no tag fits: 4 different saved links from at least 2 sites within
  21 days, or your own ideas on 3 different days within 14 days. A rule is met
  the moment the last item it needs comes in. An area is one of the frequent
  words the router kept for the capture, so read it as a hint. Text an AI wrote
  is never counted as your idea. The last 90 days are looked at.
- **Still your decision (#2476).** How much news alone should make a tag: the
  window shows counts and gives no verdict. And how long the records are kept:
  90 days is the recommendation (`SIGNAL_DAYS_KEPT` in
  `functions/src/lib/brain-capture/news-signals.js`). Nothing deletes an old
  record yet, because the database's own expiry is off for this store, and
  turning it on is a Terraform change. The window does not read old records.

No agent key can read any of this, and it is on no public page.

None of this is live until the server is deployed after the merge.

## What the API expects from Koda, in brief

- Drafts are addressed by `id`, not slug. `GET drafts` returns the list with
  each draft's `id` and `etag`; `GET drafts/{id}` returns the body.
- Every draft answer, in the list and alone, carries two links: `editUrl`,
  the Drafts page with that draft open
  (`https://hybridcloudworks.com/admin/drafts?draft=<id>`, for the owner or an
  admin, signed in), and `previewUrl`, the public preview page with a signed
  token that expires after 72 hours and shows the draft as the public page
  would. `previewUrl` is `null` while the site's preview secret is not
  seeded, and `null` on every answer to a key whose **Read drafts** switch is
  off, because whoever holds the link can read the body. Koda can hand either
  to the owner without any further call.
- Every change (`PUT`, `send-to-review`, `back-to-drafts`) carries
  the `etag` of the version Koda last read. A stale one answers
  `412 CONFLICT`: read again, then retry.
- A new draft is `POST drafts` with `{ "fields": { title, subtitle, date,
  track, part, tags, reading, body, kind, ideaOrigin } }` (title and body
  required), or `POST drafts/from-markdown` with `{ "markdown": "<the whole
  file, front matter included>" }` in the blog template's format. The
  markdown route is the safe way to create and the safe one to retry: a
  title already in Drafts or In Review answers `200` with
  `code: "ALREADY_IMPORTED"` and the existing `contentId`; a title already
  published answers `200` with `code: "PUBLISHED_ELSEWHERE"` and
  `existingId`; neither writes a second draft. `POST drafts` makes a new id
  every time, so a lost answer and a retry there would make two drafts.
- A key whose **Read drafts** switch is off still gets its answers, but
  wherever one would carry the draft as the page sees it (`draft` with
  `fields`), the text is replaced by `bodyWithheld: true` and the summary
  (id, title, stage, etag, allowed actions) stays. The markdown route's
  answers are the same for every key: a created markdown draft answers `201`
  with `contentId` and a `draft` summary that includes its `etag` (keep it;
  it is the version token for the next change); the skipped answers,
  `200 ALREADY_IMPORTED` with `contentId` and `200 PUBLISHED_ELSEWHERE` with
  `existingId`, carry no etag.
- The body is at most 256 KB. Errors are `{ "ok": false, "code", "error" }`.
- `GET published` and `GET published/{slugOrId}` answer exactly as the public
  site's own reads do.
