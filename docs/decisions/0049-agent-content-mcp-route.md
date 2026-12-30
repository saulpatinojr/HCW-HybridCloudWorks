# ADR 0049: The Agent Content API also answers Claude's custom connectors, over MCP

**Status:** Accepted
**Decision date:** 2026-12-12
**Owners:** Site owner (workload and architecture)

## Context

[ADR 0037](0037-agent-content-api.md) gave the site an Agent Content API for
content agents: plain HTTPS routes under `/api/agent-content/v1/*`, opened by
one `hcwk_…` key per agent. Koda, the owner's assistant in Meta Muse, calls
those routes as a REST connector, and that works.

The Claude Publisher key was made for Claude (Anthropic's assistant) in the
same way, but Claude never used it. Claude's custom connectors do not call
REST routes: they speak the Model Context Protocol (MCP), a JSON-RPC protocol
in which the client asks the server which tools it offers and then calls them.
A connector pointed at the v1 base URL gets no MCP answer, so Claude has
nothing to call.

Claude's own pages say a custom connector can sign in with a fixed API key
sent in a request header on every call, which is what an agent key already
is:

- [Authentication for connectors](https://claude.com/docs/connectors/building/authentication):
  static headers, sent exactly as entered, never in the URL.
- [Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/add-unlisted):
  the owner chooses **API key**, pastes the key and picks the header
  (`authorization`, `x-api-key` or `x-auth-token`).

Amended 2026-12-13: [ADR 0050](0050-agent-keys-schedule-and-publish.md) adds
six tools (writing guide, readiness, calendar, schedule, unschedule, publish),
so there are sixteen; the calendar and publish tools are listed only when their
switches, off by default, are on. There is still no delete tool.

## Purpose and decision drivers

- Claude can draft on the site the way Koda does, with the Claude Publisher
  key the site already has.
- Nothing about Koda, its key, its routes or Muse's connector changes.
- No new secret, sign-in service or credential row.
- The key's switches, limit and audit rows hold exactly as they do for the v1
  routes (and, as first decided, the rule that the API never publishes; ADR
  0050 later put publishing behind its own switch).

## Decision

The Functions app adds one route, `POST|GET /api/agent-content/mcp`
(`functions/src/lib/agent-content/mcp.js`, registered in
`agent-content-http.js`). It is an MCP server over the Streamable HTTP
transport, stateless: each POST carries one JSON-RPC message and is answered
with `application/json`; a notification gets 202; GET gets 405 after the key
check. A batch (a JSON array, allowed only by the 2025-03-26 revision) is
refused, so one request is always one call and one count against the key's
limit. The body is read under a cap as it arrives (the drafts route's own
whole-request cap plus 16 KB for the envelope), so an oversized body is never
buffered whole.

- **Sign-in.** The same key guard as the v1 routes, called once per request,
  so one MCP request counts once against the key's 120 calls a minute and a
  refusal writes the same `agent-content-denial` row, with `surface: mcp`. A
  401 carries a `WWW-Authenticate` challenge. Any agent key works; each acts
  with its own identity and switches.
- **Tools.** One tool for each v1 route that exists. As first decided there
  were ten: `get_status`, `list_drafts`, `get_draft`, `create_draft`,
  `create_draft_from_markdown`, `save_draft`, `send_to_review`,
  `back_to_drafts`, `list_published`, `get_published`. Since ADR 0050 there
  are sixteen: `get_writing_guide` (any key), `check_readiness` (Read
  drafts), `list_calendar`, `schedule_post` and `unschedule_post` (Put posts
  on the content calendar) and `publish_post` (Publish posts), the last two
  groups behind switches that start off for every key. Since
  [#2476](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2476)
  there are eighteen: `send_capture` and `get_capture_status` (Send captures to
  the Second Brain), behind a switch that starts off too. `tools/list` shows
  only the tools whose capability switch is on for the calling key. A tool
  call runs the v1 route's own handler, so the field allow-list, body cap,
  etag check, dedup, gates and audit rows are the site's own. There is no
  tool that deletes or unpublishes.
- **Protocol versions.** `2025-11-25`, `2025-06-18` and `2025-03-26`; the
  server answers with the client's version when it knows it, else the newest.
- **The Claude Publisher tab** shows a **Connect Claude** card with the
  connector's name, URL, header and first test, in place of the REST card
  Koda's tab keeps.

## Consequences and accepted risks

- Claude's servers call `api-azure.hybridcloudworks.com` through Cloudflare.
  A Terraform comment records that Bot Fight Mode once challenged plain
  `curl` to that host. If it challenges Claude's calls, the connector fails
  before the request reaches the site; the first `get_status` test shows it,
  and the fix is a Cloudflare rule, not a code change.
- The MCP route shares each key's per-minute limit with the v1 routes.
- The route answers only after the next server deploy; until then the
  connector fails with a 404 and the tab's card still describes it.

## Alternatives considered

- **OAuth through Microsoft Entra ID.** Rejected: Claude's connector expects
  dynamic client registration and an MCP `resource` parameter that Entra
  refuses (AADSTS9010010), and it would add an app registration and secret
  for a single owner.
- **A small OAuth server inside the Functions app.** Rejected: a whole
  authorization server, token store and consent page to protect one owner's
  drafts, where a header key does the same job.
- **The key in the connector's URL.** Rejected: Claude's own guidance forbids
  it, and URLs end up in logs.

## Validation and revisit triggers

- After the server deploy, a `get_status` call from Claude answers with
  `"agent": "claude"`, and Last used moves on the Claude Publisher tab.
- `functions/src/lib/agent-content/mcp.test.js` covers the tools against the
  v1 endpoint list, the switches, the refusals and a draft written end to end.
- Revisit if Claude's connectors drop static headers, if a second person needs
  a connector (per-person sign-in would then matter), or if MCP's transport
  changes in a way the stateless JSON answer no longer meets.

## Related decisions and references

- [ADR 0037](0037-agent-content-api.md): the Agent Content API and its keys.
- [ADR 0038](0038-koda-admin-access.md): the keys on allow-listed admin routes
  (not offered over MCP).
- [Agent Content API runbook](../runbooks/agent-content-api.md), part 8.
- [Model Context Protocol: transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports).
