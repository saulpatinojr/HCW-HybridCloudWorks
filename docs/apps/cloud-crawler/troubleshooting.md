# Troubleshooting

Find what you see, then follow the numbered steps. If your problem is not here, open an issue on the repository and leave
out secrets, tokens and tenant or subscription ids.

The commands work in PowerShell 7 and Git Bash except where two are shown.

## The program stops at once, with `startup_refused`

The program checks its settings before it starts and prints the reason on one line. Exit code `3` means it refused.

1. **Read the reason after `"reason":`.** You should see a variable name starting `AZURE_`, or a name starting `CC_`, or the
   words `CC_AUTH_MODE=off on the non-loopback address`.

2. **If it names an `AZURE_` variable,** remove it. This is a safety check: the program never runs with a stored Azure
   secret. Use `az login` or a managed identity instead.

    PowerShell:

    ```powershell
    Remove-Item Env:AZURE_CLIENT_SECRET
    ```

    Git Bash:

    ```bash
    unset AZURE_CLIENT_SECRET
    ```

    Replace the name if the reason names another variable. You should see nothing; start the program again.

3. **If it names a `CC_` setting,** correct that value using the table in [Configuration](configuration.md). The usual
   causes are `CC_AUTH_MODE=entra` without `CC_ENTRA_TENANT_ID` or `CC_ENTRA_AUDIENCE`, and a `CC_ENTRA_*` setting left in the
   window while sign-in is `off` (this includes `CC_AUTH_REQUIRED_ROLES`). You should see the `startup` line on the next start.

4. **If it says `CC_AUTH_MODE=off on the non-loopback address`,** the program was told to listen beyond this computer with
   sign-in off, which it refuses. This is what a bare `docker run` does, because the image listens on every address. Pick
   one fix. Turn sign-in on ([Configuration](configuration.md), "Turn on sign-in"). Or, from source, remove `CC_BIND_HOST`
   so it listens on this computer only. Or, in a lab only, add `-e CC_ALLOW_UNAUTHENTICATED_NON_LOOPBACK=true` to the
   `docker run` command ([Installation](installation.md), Route 2, step 6). You should see the `startup` line on the next
   start.

## The program does not start because of its records

This is about records kept in a file or in Azure Storage (first release after 0.3.0). The program stops on purpose: if it
started empty, its first save would replace what is there. The log has `startup_refused` with one of the words below,
followed by technical lines you can skip.

1. **Find the word after `"status":`** and do what the table says. Do not delete the records.

    | Word | What it means | What to do |
    | --- | --- | --- |
    | `records_unavailable` | The place cannot be used. For a file: its folder does not exist or may not be read. For Azure Storage: no answer, no such container, or the identity is not let in. | Make the folder, or check the address. Right after a deployment, wait: Azure can take minutes to let a new identity in, and starts the program again by itself. |
    | `identity_unavailable` | The managed identity gave no token for storage. | Check that `CC_RECORDS_IDENTITY_CLIENT_ID` is the client id of the identity attached to the container app. |
    | `records_unreadable` | The records are there, but this version cannot use them: they were written by a version that stores them in another form, or they were changed by hand. | Run the version that wrote them, or put a good copy back ([Operations](operations.md#back-up-the-records)). |
    | `records_too_large` | They are over 32 MB. | Put back an earlier copy. |

2. **To start with no records on purpose,** give `CC_RECORDS_FILE` or `CC_RECORDS_BLOB_URL` a new name. The old records
   stay where they are. On a deployment made with Terraform the next apply puts the old name back.

3. **Start the program again.** You should see `records_loaded` in the log.

## The records are not saved

The web page says "The last change is not saved yet", or `saveFailed` is `true` in the health document.

1. **Do not restart the program.** The change is still in its memory, and it tries again every minute.
2. **Save your decisions to files** on the web page: **Decisions**, **Save to a file**.
3. **Read the word after `"status":`** in the newest `records_saved` line of the log. `records_unavailable`: the disk is
   full, the folder is gone, or storage does not answer or let the program in. `records_too_large`: the records passed
   32 MB, most likely through large uploads. `records_conflict`: another copy keeps writing to the same records; give each
   copy its own.
4. **Fix that and wait a minute.** You should see `"saveFailed": false`, and the message is gone when the page loads its
   data again.

## The program says `error while attempting to bind on address`

Another program is already using the port (8080 unless you changed it).

1. **See who is using it.**

    PowerShell:

    ```powershell
    Get-NetTCPConnection -LocalPort 8080 -State Listen
    ```

    Git Bash:

    ```bash
    netstat -ano | grep ":8080"
    ```

    You should see one line whose last column is the id of the program using the port.

2. **Use another port,** unless that program is a copy of Cloud Crawler you meant to stop. Follow
   [Configuration](configuration.md), "Set a setting", with the number `8090`, then use `8090` in the health command.
   You should see the `startup` line on the next start.

## The health command cannot connect

1. **Check that the program is running.** From source, the first window must still be busy. For the container, run the
   command below. You should see one line for `hcw-cloud-crawler` with a status starting `Up`.

    ```text
    docker ps --filter name=hcw-cloud-crawler
    ```

2. **If the line is missing, read why it stopped.** A container started with `--rm` is removed when it stops, so start it
   again ([Deployment](deployment.md) step 4) and run `docker logs hcw-cloud-crawler`. You should see a `startup` line or a
   `startup_refused` line (see above).

3. **Check the address and port.** The health command uses `127.0.0.1:8080`; if you changed `PORT`, use that number.

## Docker commands cannot reach Docker

1. **Start Docker Desktop** ([install](https://docs.docker.com/desktop/setup/install/windows-install/)) and wait until it
   says it is running.

2. **Check it answers.**

    ```text
    docker version
    ```

    You should see a `Server` block as well as a `Client` block.

## A request is refused

| You see | Why | What to do |
| --- | --- | --- |
| `400` from `/mcp` | The request is not a valid MCP request. | Send a proper MCP request from an MCP client. |
| `421` `Invalid Host header` | The host name in the request is not in `CC_ALLOWED_HOSTS` (only loopback names are accepted by default). | Set `CC_ALLOWED_HOSTS` to the name callers use and restart ([Configuration](configuration.md)). |
| `403` `Invalid Origin header` | A web page on another site called `/mcp`. | Call it from a program or a server, not from a browser page. |
| `403` `this identity is not allowed to use the service` | Sign-in is on, `CC_AUTH_REQUIRED_ROLES` is set, and the valid token carries none of those app roles. | Assign the role in Entra, then get a new token. |
| `401` | Sign-in is on and the token is missing, expired, for another audience or directory, or not signed by your directory. | Get a new token for your Application ID URI followed by `/access_as_user`; with the suggested URI that is `api://<client id>/access_as_user`. The log line gives one reason word, never the token. |
| `503` | Sign-in is on and the directory's signing keys could not be fetched. | Check the server can reach the internet; retry. Requests are never let through meanwhile. |
| `forbidden: this tool needs a signed-in person` | The token belongs to a service, not a person. | Use a token a person signed in to get. |
| `forbidden: actorId does not match` | The `actorId` you sent differs from the token's. | Leave `actorId` out. |
| `invalid_request: actorId is required` | Sign-in is off and a human-only tool needs `actorId`. | Send `actorId`, or turn sign-in on. |
| `404 not_found` from `/api/...` | Only `GET /api/health` and the web page's own `GET /api/page` exist under `/api`. | Use the health address. |
| `401` or `404` instead of the web page | Sign-in is on and `CC_WEB_CLIENT_ID` is not set, or the version is older than the page. | Set it, or deploy version 0.3.0 or later. |
| `AADSTS50011` when signing in to the web page | The page's address is not listed on the app registration. | Apply the current deployment code, which adds it. |
| `AADSTS50105` when signing in to the web page | Your account is not on the list of people. | Add its object id to `sign_in_user_object_ids`, then plan and apply. |

## The answers look wrong

| You see | Why | What to do |
| --- | --- | --- |
| An empty ledger after a restart | Records are in memory only unless you choose where to keep them. | Expected; read Azure or hand the evidence in again. To keep them from now on: [Configuration](configuration.md#keep-the-records-across-a-restart). |
| Many `unknown` verdicts | The evidence is missing, older than `CC_EVIDENCE_TTL_HOURS`, or lacks the property the check reads. A single virtual machine always gives `unknown` for zone redundancy. | Hand in fresh evidence; the verdict names the missing property. |
| A rule says **Not known** on the web page, or `unknown` in a verdict, although Azure was read | A list did not come back for one of the subscriptions in scope, it was cut short, or the reading is older than the rule allows (24 hours unless the decision says otherwise). Or the rule is about a setting, which Azure's own list does not give. | Read Azure again; the page names any list that did not come back. For a rule about a setting, [add an inventory file](using-the-web-page.md#add-an-inventory-file). |
| A rule that needs a file is **Not known** again a day after the file was added | The rule was made to accept information of one day old at most, although the file is kept for seven. (The web page starts such a rule at one week.) | Change the decision and set **A reading counts for** to **One week**, or add a new file. |
| Everything is **Not known** for part of each day, with the timer on | The timer reads less often than a reading counts. | Set `CC_READ_EVERY_HOURS` (`read_every_hours`) below 24, for example 12. |
| A deleted resource is still listed under **What it found** | It is in an uploaded file, which stays listed until it runs out. The rules no longer count it once a later, complete reading lacks it. | Nothing, or wait until the file runs out. |
| The page says two copies of the app ran at once | Two people changed the same decision or review while an update was going on. The change stored first counts. | Look your decisions and reviews over, and repeat a change that is missing. |
| **Read Azure now** is grey | The program has no way to read Azure, or no subscriptions to read. | Set `CC_AZMCP_MODE` and `CC_WEB_SUBSCRIPTION_IDS`, and restart. |
| No `collection_run_azure` tool | No Azure source is set. | Set `CC_AZMCP_MODE` to `recorded`, `stdio` or `http`. |
| `collection_run_azure` answers `server_unreachable` | Hosted mode: nothing answered at `CC_AZMCP_URL`, or something that is not Azure MCP Server answered. When a run is starting the program tries to connect a second time, one second later; a tool call in the middle of a run is tried once. No evidence was written for it. | Check the address and that the Azure MCP container is running. |
| `collection_run_azure` answers `server_timeout` | Hosted mode: the server did not finish its answer within `CC_AZMCP_READ_TIMEOUT_SECONDS` (counted for the whole answer, however slowly it arrives). No evidence was written. | Read the Azure MCP container's log; raise the timeout (230 at most). |
| `collection_run_azure` answers `server_auth` | Hosted mode: Azure MCP Server refused the program's sign-in, even after a fresh token. No evidence was written. | Check `CC_AZMCP_AUDIENCE`, and that the role `Mcp.Tools.ReadWrite.All` is assigned to the program's managed identity. |
| `collection_run_azure` answers `identity_unavailable` | Hosted mode: the container's identity endpoint gave no token, so nothing was sent to the server. | Check the container app has its managed identity attached and `CC_AZMCP_IDENTITY_CLIENT_ID` is that identity's client id. |
| `collection_run_azure` answers `server_version` | Hosted mode: the server that answered is not Azure MCP Server 3.0.0. No evidence was written. | Check the Azure MCP image and its digest. |
| `collection_run_azure` answers `overloaded` | Another reading, by a person or the timer, is still going. The program does one at a time and answers this at once (version 0.3.0: in hosted mode, after five seconds). No evidence was written. | Wait for the other run to finish, then run it again. |
| A run finishes with `errors` that say `tool_error` | A tool answered an error, or answered something the program could not read or store (not valid JSON, or empty). Nothing was stored for that tool. | Run it again; if it repeats, read the Azure MCP container's log. |
| Evidence is refused with `too_large` and "nested deeper than 100 levels" | The document has too many levels inside each other to be kept. | Hand in the part you need. |
| A run finishes with `errors` such as `server_timeout` | One tool failed in the middle of a run. The run recorded the code and went on; nothing was made up for the missing result. | Run it again; checks that needed the missing result answer `unknown` until then. |
| `stdio` mode fails to start | Node.js is missing (22 or later; 26 is the version CI uses), you are offline, or you are not signed in. | Install Node.js 26, run `az login`, and follow [Configuration](configuration.md), "Use real Azure data". |
| `"production": false` | It always says this. | Nothing to fix. |

## A check fails

| You see | Why | What to do |
| --- | --- | --- |
| `check-lockfiles.sh` says the export drifted | `pyproject.toml` changed without new lock files. | Run `make lock` (it runs `uv lock`, then `scripts/export-lockfiles.sh`) and commit both files. On a Dependabot pull request, comment `@dependabot recreate`: the `dependabot-lockfiles` workflow regenerates the export on the new commit. |
| `check-versions.sh` says a `FROM` is neither an earlier stage nor the pinned image | `infrastructure/docker/versions.env` and the `FROM` lines of the Dockerfile name different base images or digests, or the tag in `PYTHON_IMAGE` does not carry `PYTHON_VERSION`. | Change `versions.env` and every `FROM` line together so they name the same `python:<tag>@sha256:<digest>` (`infrastructure/README.md` says how to resolve the digest), then run `bash scripts/check-versions.sh` again. |
| A test about `.trivyignore.yaml` fails | An accepted-risk entry is past its expiry date. | Renew or remove it (README, "Image scan and accepted risk"). |
