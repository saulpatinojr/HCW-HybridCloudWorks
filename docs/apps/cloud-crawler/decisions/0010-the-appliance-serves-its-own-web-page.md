# 0010. The appliance serves its own web page

- **Status:** Accepted
- **Date:** 2026-12-26
- **Owners:** Hybrid Cloud Works owner (saulpatinojr)
- **Issue:** none. The owner asked for it on 2026-12-26 ("build the web page") and approved the design shown that day.

## Context

Until now the appliance could be used only by a command or by an AI assistant that speaks MCP (the protocol its tools
answer on). [Decision record 0009](0009-the-appliance-may-be-opened-to-listed-addresses.md) opened it to listed addresses
and named a web page as the friendlier way in, to be decided when one was built. The approved proposal gives the
screens to the website, but the website does not use this edition, so its operators had no screen at all.

## Decision

1. **The appliance serves the page itself**, at its own address. It is a handful of plain files in the image: no
   framework, no build step, nothing loaded from another site.
2. **The page is a client of the same tools as everyone else.** It calls `/mcp` with the person's own token, so every
   rule there (sign-in, roles, human-only tools) applies to it unchanged. One small route is added, `GET /api/page`,
   behind the sign-in: which subscriptions to offer, and whether Azure can be read.
3. **Only the page's files answer without a token**, plus the three identifiers a sign-in needs (directory, client,
   scope), by exact address and for reading only. A browser has to load a page before it can sign in. None of
   it says anything about what the appliance has read.
4. **People sign in with the client of record 0009**, using the authorization code flow with PKCE (a one-time proof that
   the browser that asked is the browser that gets the answer). There is no secret. The token is kept in the tab's memory
   only; reloading asks Microsoft again, which usually needs no click.
5. **It is there only where it can be used.** With sign-in off, always, on this computer. With sign-in on,
   only when `CC_WEB_CLIENT_ID` is set, which the deployment does while the appliance is open to an address.
6. **The page decides nothing.** Verdicts come from the engine's detectors; the page shows them.

## Alternatives considered

| Alternative | Benefits | Drawbacks | Reason not selected |
| --- | --- | --- | --- |
| Put the screens on the website | One place for all screens | The website would need a way into each deployment | The website integrates only with the lab edition |
| A separate web app next to the appliance | Can change on its own | A third container to pay for, secure and update | Out of proportion for a few files |
| Azure Container Apps' built-in sign-in | No sign-in code in the page | Needs a stored client secret, and a second kind of session | The App holds no secret |
| Microsoft's sign-in library (MSAL) | Maintained by Microsoft | A large bundled dependency and a build step; by default it stores tokens in the browser | About a hundred lines cover the one flow used here |

## Consequences

- Someone at a listed address can load the empty page and see the directory and client identifiers. These are not
  secrets; every Microsoft sign-in address shows them.
- The sign-in code in the page is ours to maintain.
- A strict content policy (a rule the browser enforces) stops scripts from any other site, and text from Azure is
  always shown as text.
- The page shows what the ledger holds, and the ledger is in memory: a restart empties it.
- No change in cost.

## Validation

On 2026-12-26 the whole journey was driven in a real browser (Microsoft Edge) with made-up data, once with sign-in off
and once against a stand-in for Microsoft Entra.

Later that day version 0.3.0 was released and put on the development deployment. The page loaded in Edge and reached
Microsoft's sign-in screen without an error, and `/api/page` and `/mcp` answered 401 without a sign-in. The owner then
signed in with the real Microsoft Entra and said it works; that is the owner's statement, with no further detail.

**Not verified:** making a decision or answering a review on the deployment, browsers other than Edge, and a person who
is not listed being refused. The App's
[validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md) holds the details.

## Rollback or revisit trigger

- **Switch it off** by removing `CC_WEB_CLIENT_ID`; the tools keep working. Closing the appliance also removes it.
- **Reopen this record** when the page should serve more than one directory, when it needs a chat, or when the ledger is
  saved and people expect to find each other's work.
