# ADR 0065: How a visitor's browser gets into its own lab workspace

**Status:** Accepted (the owner approved option I on 2026-12-31). The code is merged, and the owner
made the two Coder accounts and their tokens the same day. The first live test, with
one visitor, passed on 2026-12-31. The owner decided the same day to skip the longer test in the runbook, with
two visitors, because this is a testing estate and not production
**Decision date:** 2026-12-31 (proposed 2026-12-30)
**Owners:** Workload owner and architecture owner

## Context

A visitor session is a one-hour lab workspace that the site starts for somebody who is not in our GitHub
organization ([ADR 0032](0032-learner-labs-platform.md), amendment of 2026-10-17). Coder, the program on the lab
host that runs the workspaces, asks everyone who opens a workspace to be signed in. The site makes the workspace and
then gives the visitor's browser only its address, so the visitor would meet a sign-in page they cannot use.

This record was written by reading Coder's documentation and source at the version the lab host pins, v2.40.4
(`coder_image_tag` in `lab-host/ansible/group_vars/all.yml`), on 2026-12-30. Nothing was tried on a running Coder.

**The sign-in page is not the first thing that fails.** The start itself cannot work today, because Coder refuses
the visitor's account before a workspace is asked for:

| What the site sends | What Coder v2.40.4 does |
|---|---|
| A new user with a password | Refuses it (403) while password sign-in is off, and it is off on our host ([`users.go`, line 544](https://github.com/coder/coder/blob/v2.40.4/coderd/users.go#L544-L551)) |
| The sign-in type under the name `user_login_type` | Does not know that name. Its own is `login_type`, so it assumes a password ([`users.go` in `codersdk`, line 176](https://github.com/coder/coder/blob/v2.40.4/codersdk/users.go#L170-L189)) |
| No organization for the user | Refuses it (400): at least one is required ([line 553](https://github.com/coder/coder/blob/v2.40.4/coderd/users.go#L553-L565)) |

No other sign-in type rescues the present design, where each visitor gets a Coder user of their own:

- **None.** Only for a "service account", which needs a paid licence
  ([`headless-auth.md`](https://github.com/coder/coder/blob/v2.40.4/docs/admin/users/headless-auth.md)). We run the
  free edition.
- **An outside identity provider.** Refused, because none is set up, and setting one up is a new credential.
- **GitHub.** Accepted. But our template reads the owner's other workspaces with a key Coder makes for the owner,
  and Coder makes that key a GitHub one, which it refuses for a user with no GitHub account linked
  ([`provisionerdserver.go`, line 3233](https://github.com/coder/coder/blob/v2.40.4/coderd/provisionerdserver/provisionerdserver.go#L3233-L3239);
  [`apikey.go`, line 319](https://github.com/coder/coder/blob/v2.40.4/coderd/httpmw/apikey.go#L318-L334)). The
  template then stops the start on purpose.

And even with a user, there is the permission: **only a Coder `Owner` may make a key for another user**
([`sessions-tokens.md`, line 64](https://github.com/coder/coder/blob/v2.40.4/docs/admin/users/sessions-tokens.md)).
An `Owner` can do everything in Coder, to every learner's workspace. The token the site uses (the broker token) has
not been made yet, and it should not be that powerful.

## Purpose and decision drivers

- A visitor reaches their own workspace and nothing else in Coder.
- The way in lasts at most the session's hour and stops when the session ends.
- No key is ever in an address, because addresses end up in logs, browser history and shared links.
- The site's own token can do less, not more.
- These stay as they are: password sign-in off, no workspace open to the public.

## Options

Every option shows the workspace in a frame on the site's lab page. Two of the tests come out the same for all of
them, so they are not in the table:

- **Third-party cookie rules do not block it.** Browsers judge by *site*, meaning the registered domain, and
  `hybridcloudworks.com` and everything under `coder.lab.hybridcloudworks.com` are
  [one site](https://developer.mozilla.org/en-US/docs/Glossary/Site). Learners' panes already work this way
  (ADR 0032, amendment of 2026-09-28). A preview copy of the site on another domain would not work.
- **Framing needs no change.** The lab host already lets only our site frame these addresses, and the site's own
  policy (`frame-src`) already lists them.

| Option | Only their own workspace? | Short, and ends with the session? | Key kept out of addresses? | A leaked link gives | After a refresh | Needs | Result |
|---|---|---|---|---|---|---|---|
| A. Turn password sign-in back on | No: a full Coder account | Partly | Yes | Nothing | Works | Weakens the host for everyone | Ruled out |
| B. A full Coder sign-in cookie for the visitor, on Coder's main address | No: the dashboard and the whole Coder API for that account | Yes | Yes | Nothing | Works | An `Owner` token | Rejected |
| C. Coder's own hand-over: it puts an encrypted key in the address and swaps it for a cookie | Yes for a limited key, but the cookie is sent to every workspace address | Usable again for a minute, not once | **No** | The workspace, for up to a minute | Works | A signed-in account to start from | Rejected |
| D. Coder's signed app token on its own | Yes | One minute, and only a signed-in browser can renew it | Yes | Nothing | Stops after a minute | A paid feature to make one outside Coder | Not workable |
| E. Share the editor with the public | Anyone with the address gets in | Lasts as long as the workspace | The address *is* the key | **The workspace** | Works | A template change | Ruled out |
| F. Share the editor with "authenticated" users | No: open to every Coder user | Lasts as long as the workspace | Yes | The workspace, to any learner | Works | The visitor still has to be signed in | Not workable |
| G. As today, one Coder user per visitor, with a limited key handed to the workspace's own address | Yes | Yes | Yes | Nothing | Works | An `Owner` token, and a user type Coder does not offer us | Rejected |
| H. One ordinary Coder account owns every visitor workspace; each visitor gets a key for one workspace, handed to that workspace's own address | Yes, by the key's limit alone | Yes | Yes | Nothing | Works | One member's token, a new page and rules on the lab host, a template change | Possible, second choice |
| **I. As H, with one ordinary account for each visitor place (two today)** | **Yes, twice over: another account and the key's limit** | **Yes** | **Yes** | **Nothing** | **Works** | As H, with one more account and one more token | **Recommended** |

Where the less obvious cells come from: C,
[`token.go`, line 67](https://github.com/coder/coder/blob/v2.40.4/coderd/workspaceapps/token.go#L67-L73) and
[`proxy.go`, line 224](https://github.com/coder/coder/blob/v2.40.4/coderd/workspaceapps/proxy.go#L224-L336); D,
[`provider.go`, line 15](https://github.com/coder/coder/blob/v2.40.4/coderd/workspaceapps/provider.go#L13-L20) and the
[workspace proxy page](https://github.com/coder/coder/blob/v2.40.4/docs/admin/networking/workspace-proxies.md); E and F,
[`port-forwarding.md`, line 98](https://github.com/coder/coder/blob/v2.40.4/docs/admin/networking/port-forwarding.md)
and [`db.go`, line 326](https://github.com/coder/coder/blob/v2.40.4/coderd/workspaceapps/db.go#L326-L332).

## Decision

**Option I, accepted.** It changes one part of the 2026-10-17 decision: visitors stop getting a Coder user each.

**Who owns the workspaces.** The site already gives each running visitor session one of a fixed number of numbered
places (two by default). Each place gets an ordinary Coder account of its own, kept only for this: a plain member, no
`Owner`, no admin role. The site holds one token per account, and a token reaches that account's workspaces only.

**What the visitor gets.** When the workspace is made, the site asks Coder for a key with three limits:

- it can only *open apps* (the scope `coder:application_connect`), so the web terminal refuses it and Coder's API gives
  it nothing about users or workspaces
  ([`scopes.go`, line 90](https://github.com/coder/coder/blob/v2.40.4/coderd/rbac/scopes.go#L90-L101));
- it works for that one workspace (an "allow list" with that workspace's id)
  ([`policy.rego`, line 366](https://github.com/coder/coder/blob/v2.40.4/coderd/rbac/policy.rego#L366-L392));
- it runs out when the session does. Coder does not extend a key of this kind while it is used
  ([`apikey.go`, line 471](https://github.com/coder/coder/blob/v2.40.4/coderd/httpmw/apikey.go#L471-L480)).

**How it gets into the browser.** Without an address ever holding it:

1. The answer to **Start visitor session** carries the key, once. The site does not store it, only the key's public
   id, and the status route never gives it again.
2. The pane opens a small fixed page on the workspace's own address, under `/_hcw/visitor/`.
3. That page tells the site's page it is ready. Each side checks the other's exact address and window, and the site's
   page passes the key across once (`postMessage`, a message between two browser windows).
4. The page sends the key to its own address in an `Authorization` header. The web server there (Caddy) checks its
   shape and keeps it in a cookie of its own. The cookie is for that one address only (a name starting `__Host-`),
   scripts cannot read it (`HttpOnly`), and it lasts no longer than the session.
5. The page waits until the editor answers, then opens it. On every request after that, Caddy removes any Coder
   cookie the browser sent, removes its own, and passes the key to Coder itself.

Caddy keeps no access log on the lab host today. If one were turned on, it hides `Authorization`, `Cookie` and
`Set-Cookie` [by default](https://caddyserver.com/docs/caddyfile/directives/log). Without an access log it still writes
a request's headers in some warnings, for example when an answer stops half-way. So Caddy passes the key to Coder in
Coder's own session cookie, which is one of the three it hides, and never in the `Coder-Session-Token` header, which it
would write out in full.

**When the session ends.** The key is deleted first, then the workspace. New requests are refused at once. An editor
connection that is already open can last until the workspace stops.

**After a refresh.** The same browser still has the cookie. A different browser does not, and is not given a new key,
even on the same network, where the site counts people as one visitor. It is told to end the session and start again.

## Rules the build must keep

An independent review of this record found these. Without them the design is not safe enough to switch on.

- **Only the editor's exact address answers.** On a visitor account's addresses Caddy serves
  `code-server--<workspace>--<account>` and refuses every other app or port, and every address that uses the account's
  id instead of its name. The reason: a visitor has a command line inside the workspace, and from there they may be
  able to publish an app of their own as public, which the free edition does not prevent
  ([`subagent.go`, line 222](https://github.com/coder/coder/blob/v2.40.4/coderd/agentapi/subagent.go#L222-L242)).
- **No request from another address.** Coder lets apps of one owner call each other with cookies
  ([`cors.go`, line 111](https://github.com/coder/coder/blob/v2.40.4/coderd/httpmw/cors.go#L111-L126)), and to a
  browser all these addresses are one site. So Caddy refuses a request whose `Origin` is given and is not that same
  address.
- **Caddy answers everything under `/_hcw/` itself,** whatever the method, with a strict content policy and
  `no-store`. A request that fell through to Coder would hand the `Authorization` header to the workspace.
- **The accounts hold nothing.** A visitor can read what Coder keeps for the account, its Git key and any stored
  secrets included ([`gitsshkey.go`, line 119](https://github.com/coder/coder/blob/v2.40.4/coderd/gitsshkey.go#L119-L165)).
  So: no secret stored, no other service linked, that Git key registered nowhere, and an address that is not
  personal.
- **Nobody signs in as these accounts.** Signing out of one ends the keys of its visitors.

## What it needs

From the owner:

1. The decision. **Given: option I, on 2026-12-31.** The other answers were H (cheaper by one account and one token,
   with one barrier fewer) or keeping visitor sessions off.
2. Two Coder accounts for visitors, made by an `Owner`, as ordinary members of the sign-in type GitHub with no GitHub
   account linked. That way nobody can sign in as them, and the full-power key Coder makes for the owner at each start
   is one it then refuses. This is read from the source and must be tried first.
3. One token for each account, made once by an `Owner`. The first can be the broker token
   (`CODER-BROKER-TOKEN`), which has not been made yet; the second is a **new secret**. Expected scopes, not measured:
   `coder:workspaces.create`, `coder:workspaces.delete`, `coder:application_connect`, `api_key:create`,
   `api_key:read`, `api_key:delete`, `organization:read` and `user:read`.
4. A run on the lab host, after the host changes merge.

In the code:

| Where | What |
|---|---|
| `functions/src/lib/labs/visitor-*.js` | Stop making and deleting users. Use the token of the place taken. Make the key, keep its id, delete it at the end |
| `lab-host/coder/templates/hcw-lab/` | For these accounts, skip the look-up of the owner's other workspaces, which Coder would refuse, and keep the account's name and address out of the workspace. With an account per place, one workspace per account is already the limit |
| `lab-host/ansible/roles/coder/` and `lab-host/coder/` | The page and the Caddy rules above, answering only on the visitor accounts' addresses |
| `frontend/` | The visitor pane opens that page and passes the key |
| `infra/` and the admin portal | The second secret, with its register row, card and test |

### Choices made while building it

The rules above did not settle these. Each keeps to them, or is stricter.

- **The accounts are called `hcw-visitor-1` and `hcw-visitor-2`.** The site, the lab host and the workspace template
  have to know the same names, so they are fixed in the code. At every start the site asks Coder whose token it holds,
  and goes no further unless it is that place's account, a plain member with the sign-in type GitHub. An `Owner`'s
  token is refused.
- **An account must be empty before a visitor gets it.** The site counts the account's workspaces first. If one is
  left over from a clean-up that never finished, nobody is put beside it: the start is refused until a person has
  removed it.
- **A place is free again only when the workspace is really gone.** Coder answers "accepted" to a delete and does it
  later. The site used to learn that it had finished from Coder letting go of the visitor's user. Now it reads the
  workspace back. So a place stays taken for about two minutes after a session ends.
- **"Not there" is believed only when it can be true.** Coder answers "not found" both for a thing that is gone and for
  one the token may not see. For a workspace the site knows by its id, only Coder's "deleted" answer counts. For the
  rest, the site first checks that the token is that place's account. So two tokens stored in each other's rows cannot
  make the site forget a workspace that is still running.
- **Every session has an address of its own.** A workspace is called by its lab and eight characters of the session's
  id. A browser keeps things for an address, such as scripts and saved pages. With fixed names, the second of two
  visitors who share a browser would have met what the first one's lab left there.
- **The key's limits are read back before it is used.** Coder ignores a field it does not know. If an upgrade renamed
  one of the three limits, Coder would give an unlimited key and no error, so the site checks what it got.

## Consequences and accepted risks

- **The site's tokens can do less than planned, but not nothing.** If one leaked, somebody could make, change, open,
  publish and delete that account's workspaces, and delete its keys. They could not touch a learner, a template or a
  setting.
- **The key is handed over once, but it is not single-use.** A visitor can copy their own key out of their own
  browser and use it elsewhere until the session ends. It opens only the workspace they already have.
- **Another page under our own domain could lock a visitor out** by planting a cookie. The `__Host-` name and Caddy
  removing Coder's cookies are there to stop that. It would never have let anyone in.
- **Other ports do not open.** An app the visitor starts on its own port is not reachable at an address of its own.
- **One visitor follows another on the same account.** That is why the accounts must hold nothing.
- **It depends on names inside Coder** (cookies, headers and scopes), so they are checked again at each Coder upgrade.

## Alternatives considered

The table above. G keeps today's design, but needs the most powerful role in Coder and a kind of user that the free
edition does not offer. H is I with one account. Its two visitors would share an owner, so only the key's limit would
keep them apart, and people sign in to their own cloud accounts inside a lab. Leaving visitor sessions off for good is
also safe and costs nothing: the labs stay open to invited learners, and every lab has instructions for running it at
home.

## Validation and revisit triggers

Before the switch stays on, on the lab host, with two sessions open at once:

1. Each browser opens its own editor with no sign-in page.
2. Each visitor's key, sent to the other's workspace, is refused.
3. The key gets nothing from Coder itself: `/api/v2/users/me` answers 404, `/api/v2/workspaces` answers an empty list,
   and the web terminal, making a new key and Coder's own hand-over (option C) are all refused.
4. A page in one workspace cannot call the other with the browser's cookies.
5. An app published as public from inside a workspace does not answer.
6. After **End session** a new request with the key is refused at once.
7. A search of the lab host's and the site's logs finds no part of the key after its dash. (The part before the dash is
   its public id, which Coder logs.)

Look again when Coder moves to a new release line, when the free edition offers service accounts, when the number of
visitor places changes, or when the site's pane moves to another domain.

## Related decisions and references

- [ADR 0032](0032-learner-labs-platform.md): the lab platform, and visitor sessions (amendment of 2026-10-17)
- [Lab host runbook](../runbooks/labs-host.md), "Visitor lab sessions"
- Coder v2.40.4: [API and session tokens](https://github.com/coder/coder/blob/v2.40.4/docs/admin/users/sessions-tokens.md),
  [key scopes](https://github.com/coder/coder/blob/v2.40.4/docs/reference/api-key-scopes.md),
  [password sign-in](https://github.com/coder/coder/blob/v2.40.4/docs/admin/users/password-auth.md)
- MDN: [Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)
