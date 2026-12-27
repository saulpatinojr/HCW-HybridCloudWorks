# Configuration

Cloud Crawler is configured with environment variables (named settings you set in the window before you start the
program). It does not read a `.env` file; [`.env.example`](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/.env.example) only lists every name. A wrong value makes the
program stop at start-up and name the setting.

> **Never put a secret in a setting.** The program refuses to start if `AZURE_CLIENT_SECRET`,
> `AZURE_CLIENT_CERTIFICATE_PATH`, `AZURE_CLIENT_CERTIFICATE_PASSWORD`, `AZURE_USERNAME` or `AZURE_PASSWORD` is set.

## Set a setting

A setting lasts only for the window you set it in. See
[environment variables in PowerShell](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_environment_variables).

PowerShell:

```powershell
$env:PORT = "8090"
```

Git Bash:

```bash
export PORT=8090
```

You should see nothing. The next start listens on port 8090. To undo it, run `Remove-Item Env:PORT` (PowerShell) or
`unset PORT` (Git Bash).

## The settings

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | The port to listen on. |
| `CC_BIND_HOST` | `127.0.0.1` (the image sets `0.0.0.0`) | The address to listen on. `127.0.0.1` means this computer only. With sign-in off, any other address is refused at start-up unless the lab-only setting below is `true`. |
| `CC_ALLOW_UNAUTHENTICATED_NON_LOOPBACK` | empty | **Lab only.** `true` lets the program start without sign-in on an address other than this computer's own. Refused when sign-in is on. The image never sets it. |
| `CC_ALLOWED_HOSTS` | empty | Host names callers use to reach `/mcp`, separated by spaces or commas. Any other name gets `421`. |
| `CC_AZMCP_MODE` | `off` | Where Azure data comes from: `off` (none), `recorded` (made-up recordings), `stdio` (real Azure MCP Server 3.0.0 started on your computer), `http` (a hosted Azure MCP Server 3.0.0; see [Connect to a hosted Azure MCP Server](#connect-to-a-hosted-azure-mcp-server)). |
| `CC_AZMCP_RECORDINGS` | `samples/azure-mcp` | The folder the `recorded` mode replays. |
| `CC_AZMCP_URL` | empty | With `http`: the address of the Azure MCP Server. It must start with `https://`, unless the host is `127.0.0.1` or `localhost`. |
| `CC_AZMCP_AUTH` | `managed-identity` with `http` | With `http`: `managed-identity`, or `none` for a test server on this computer only. |
| `CC_AZMCP_AUDIENCE`, `CC_AZMCP_IDENTITY_CLIENT_ID` | empty | With `managed-identity`: `api://` and the client id of the Azure MCP Server's app registration, and the client id of the appliance's own managed identity. Identifiers, not secrets. |
| `CC_AZMCP_CONNECT_TIMEOUT_SECONDS`, `CC_AZMCP_READ_TIMEOUT_SECONDS` | `5`, `180` | With `http`: how long to wait for a connection (1 to 30), and how long one request may take in all, from sending it to the last byte of its answer (10 to 230). |
| `CC_AUTH_MODE` | `off` | `off` or `entra` (Microsoft Entra sign-in). |
| `CC_ENTRA_TENANT_ID` | empty | Your directory (tenant) id. Needed with `entra`. |
| `CC_ENTRA_AUDIENCE` | empty | The accepted audience values, separated by spaces. Needed with `entra`. |
| `CC_AUTH_REQUIRED_ROLES` | empty | Optional, with `entra`. App role values, separated by spaces or commas. A token must carry at least one, or the answer is `403`. |
| `CC_ENTRA_HUMAN_SCOPE` | `access_as_user` | The scope a person's token needs for the human-only tools. |
| `CC_WEB_CLIENT_ID` | empty | With `entra`: the client id of the app registration people sign in with on the [web page](decisions/0010-the-appliance-serves-its-own-web-page.md). Empty means no page. It also needs an `api://` value in `CC_ENTRA_AUDIENCE`. Refused with sign-in off, where the page is always there. An identifier, not a secret. |
| `CC_WEB_SUBSCRIPTION_IDS` | empty | The subscriptions the web page offers to read, separated by spaces or commas (at most 50). Shown only to someone signed in. It gives no access: what can be read is decided by the Azure roles. |
| `CC_RECORDS_FILE` | empty | First release after 0.3.0. A file on this computer that keeps the records across a restart; its folder must exist. See [Keep the records across a restart](#keep-the-records-across-a-restart). Not together with the next one. |
| `CC_RECORDS_BLOB_URL`, `CC_RECORDS_IDENTITY_CLIENT_ID` | empty | First release after 0.3.0. The same, in Azure Storage: the address of one file there, and the client id of the managed identity that may read and write it. They need each other. An address and an identifier, not secrets. |
| `CC_PARTLY_READ_SUBSCRIPTION_IDS` | empty | First release after 0.3.0. The subscriptions of which the Azure MCP identity may read only some resource groups, separated by spaces or commas. Azure lists those as if there were no others, so the program has to be told: no rule about such a subscription is then shown as fully checked. The deployment sets it from `reader_scopes`. |
| `CC_READ_EVERY_HOURS` | `0` | First release after 0.3.0. Read Azure by itself every so many hours (1 to 168) and check every accepted decision. `0` means only when a person asks. See [Read Azure on a timer](#read-azure-on-a-timer). |
| `CC_ENTRA_CLOCK_SKEW_SECONDS`, `CC_ENTRA_JWKS_CACHE_SECONDS` | `60`, `900` | Token time tolerance (0 to 300) and signing-key cache time (60 to 86400). |
| `CC_MAX_UPLOAD_BYTES`, `CC_MAX_ROWS` | `5242880`, `5000` | Largest request body, and the most rows one Resource Graph export may give. For a Terraform state or plan the limit is on mapped resource rows (the resources of the types the engine reads) and the node pools folded into their clusters, added together; resources of other types and data sources are not counted against it. |
| `CC_EVIDENCE_TTL_HOURS` | `24` | How long a reading of Azure counts. An uploaded file counts for seven days whatever this says. A rule can ask for something fresher (24 hours unless the decision says otherwise). |

Entra settings (including `CC_AUTH_REQUIRED_ROLES`) with `CC_AUTH_MODE` left `off`, or `entra` without a tenant id or audience, stop the program at start-up. So does sign-in `off` on a non-loopback address without the lab-only setting.

The hosted settings (`CC_AZMCP_URL`, `CC_AZMCP_AUTH`, `CC_AZMCP_AUDIENCE`, `CC_AZMCP_IDENTITY_CLIENT_ID`) with `CC_AZMCP_MODE` set to anything but `http` also stop the program at start-up. So does `http` without an address, with a plain `http://` address that is not this computer's own, or without the audience and the client id.

The same goes for the records and the timer: `CC_RECORDS_FILE` together with `CC_RECORDS_BLOB_URL`, one of the two storage settings without the other, or `CC_READ_EVERY_HOURS` without both `CC_AZMCP_MODE` and `CC_WEB_SUBSCRIPTION_IDS` stops the program at start-up.

## Keep the records across a restart

*From the first release after 0.3.0.*

The records are your decisions, the answers to reviews, the results of checks, and what was read from Azure or uploaded.
By default they are in memory only, so a restart empties them. You can have them kept in one of two places. Sign-in
tokens are never among them, and what looks like a secret is removed before it is kept. They do name your resources, so
treat the file as confidential.

### In a file on this computer

1. **Make a folder for it.**

    PowerShell:

    ```powershell
    New-Item -ItemType Directory -Force "$HOME/hcw-cloud-crawler"
    ```

    Git Bash:

    ```bash
    mkdir -p "$HOME/hcw-cloud-crawler"
    ```

    PowerShell shows the folder; Git Bash shows nothing.

2. **Name the file,** in the window you start the program from. The program makes the file itself.

    PowerShell:

    ```powershell
    $env:CC_RECORDS_FILE = "$HOME/hcw-cloud-crawler/ledger.json"
    ```

    Git Bash:

    ```bash
    export CC_RECORDS_FILE="$HOME/hcw-cloud-crawler/ledger.json"
    ```

    You should see nothing.

3. **Start the program** as before.

4. **Check it.** Run the health command from [Quick start](quick-start.md) step 5. Under `ledger` you should see
   `"kept": "file"` and `"saveFailed": false`. On the web page, **Settings** says **Yes** at "Records survive a restart".

Give each running copy of the program a file of its own. In a container the file has to be in a folder mounted from the
host, or it is lost with the container; the image runs as user id 10001, which must be able to write there.

### In Azure Storage

[Deploy to Azure](deploy-to-azure.md#keep-the-records-and-read-on-a-timer) sets this up for you with one line. If you do
it yourself, `CC_RECORDS_BLOB_URL` must look exactly like
`https://hcwsamplestrecords.blob.core.windows.net/records/ledger.json`: Microsoft's public storage address, one
container, one name ending in `.json`, and nothing after it. An address with an access signature (SAS, a link that opens
the file for whoever has it) is refused, and there is no setting for an account key. `CC_RECORDS_IDENTITY_CLIENT_ID` is
the client id of a managed identity with the role **Storage Blob Data Contributor** on that container. It works only
inside Azure, where a managed identity exists.

### What happens when something goes wrong

- **The records cannot be read at start-up.** The program does not start, so that it never writes empty records over
  them. Storage that does not answer is asked again for a minute and a half first.
- **A save fails.** The change is still in memory, the page says that it is not saved, and the program tries again every
  minute. Do not restart it until `saveFailed` is `false`.
- **The records grow over 32 MB.** They are not saved any more, and `saveFailed` turns `true`. Old results and expired
  readings are dropped along the way, so this takes a lot of large uploads.

[Troubleshooting](troubleshooting.md) has the steps for each.

## Read Azure on a timer

*From the first release after 0.3.0.*

Set `CC_READ_EVERY_HOURS` and the program reads the subscriptions in `CC_WEB_SUBSCRIPTION_IDS` by itself, then checks
every accepted decision. It also needs `CC_AZMCP_MODE`.

**Choose less than 24, for example 12.** A reading counts for 24 hours (`CC_EVIDENCE_TTL_HOURS`), so with 24 or more
between two readings the rules say "Not known" until the next one.

The first reading comes right after the start when nothing was read yet, or when the last reading is older than the
number of hours. If records are kept and the last reading is recent, it waits for the rest of the time. A reading that
fails is not repeated early: the next one comes at its usual time, and the web page says that the last one did not get
everything. You can still press **Read Azure now**. One reading runs at a time, so while the timer is reading, the
button answers that another run is going.

You should see "Every 12 hours" under **Settings** on the web page, at "Reads Azure by itself".

## Use real Azure data

This mode starts Azure MCP Server 3.0.0 with your own Azure sign-in and only reads. The project's automated tests
never use a live account ([Known limitations](known-limitations.md)). You need [Node.js](https://nodejs.org/en/download)
26 and the [Azure CLI](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli).

1. **Sign in.** See [Sign in with Azure CLI](https://learn.microsoft.com/en-us/cli/azure/authenticate-azure-cli).

    ```text
    az login
    ```

    You should see your browser open, and then your subscriptions listed.

2. **Start the program.** `AZURE_TOKEN_CREDENTIALS` is the only `AZURE_*` setting passed on to Azure MCP Server.

    PowerShell:

    ```powershell
    $env:AZURE_TOKEN_CREDENTIALS = "AzureCliCredential"; $env:CC_AZMCP_MODE = "stdio"; uv run python -m cloud_crawler_appliance
    ```

    Git Bash:

    ```bash
    AZURE_TOKEN_CREDENTIALS=AzureCliCredential CC_AZMCP_MODE=stdio uv run python -m cloud_crawler_appliance
    ```

    You should see a `startup` line with `"azmcp":"stdio"`.

3. **Check it.** Run the health command from [Quick start](quick-start.md) step 5. You should see
   `"azureConnectivity": "stdio-developer-credential"`.

## Connect to a hosted Azure MCP Server

A hosted Azure MCP Server is one that runs somewhere else, in its own container, instead of being started on your
computer. Cloud Crawler calls it over HTTP and signs in to it with a managed identity (an identity Azure gives to a
running resource, with no password or key). The design is
[decision record 0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md).

> **This has run once on real Azure**, in a development deployment on 2026-12-26, with a real managed identity
> ([validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)).
> The deployment code sets these values for you ([Deploy to Azure](deploy-to-azure.md)). What is still untested is
> in [Known limitations](known-limitations.md).

The settings, all of them identifiers or numbers and none of them a secret:

| Setting | Value |
| --- | --- |
| `CC_AZMCP_MODE` | `http` |
| `CC_AZMCP_URL` | The Azure MCP Server's address, starting with `https://`. |
| `CC_AZMCP_AUDIENCE` | `api://` followed by the client id of the Azure MCP Server's app registration. |
| `CC_AZMCP_IDENTITY_CLIENT_ID` | The client id of Cloud Crawler's own managed identity. |

`CC_AZMCP_AUDIENCE` must be exactly `api://` (in lower case) followed by the client id, which is a GUID (32
hexadecimal digits in five groups, such as `00000000-0000-0000-0000-000000000004`). That is the Application ID URI
Microsoft Entra suggests when you expose an API. A custom Application ID URI, such as `api://my-name` or an
`https://` address, is refused at start-up: if the app registration uses one, change it to the suggested form, or
the program will not start in this mode.

Inside an Azure container app that has a managed identity, Azure itself provides two more values, `IDENTITY_ENDPOINT`
and `IDENTITY_HEADER`
([Managed identities in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/managed-identity)).
You never set those by hand, and Cloud Crawler never writes them anywhere.

You should see, on the health address, `"azureConnectivity": "http-managed-identity"`. That says what is configured;
it does not prove the server answers. The first `collection_run_azure` does that: it either returns evidence, or an
error that starts with a code from the table in [Troubleshooting](troubleshooting.md), and in that case it writes no
evidence at all.

## Turn on sign-in

With sign-in on, every route except `GET /api/health` needs a Microsoft Entra access token. Do these steps in order.

1. **Register the app.** Open the [Microsoft Entra admin center](https://entra.microsoft.com), then Identity,
   Applications, App registrations, New registration. Name it `HCW Cloud Crawler API`, choose "Accounts in this
   organizational directory only", leave Redirect URI empty and select Register
   ([Microsoft's steps](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)). You should
   see the Overview page with "Application (client) ID" and "Directory (tenant) ID". Keep this page open.

2. **Expose a scope.** Open Expose an API. Next to "Application ID URI" select Add and accept the suggested value. Then
   add a scope named `access_as_user`, "Admins and users" can consent, display name `Act as the signed-in user`, state
   Enabled ([Microsoft's steps](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-configure-app-expose-web-apis)).
   You should see the scope listed.

3. **Allow only chosen people.** Open Enterprise applications, select `HCW Cloud Crawler API`, Properties, set
   "Assignment required?" to Yes and save, then add the people under Users and groups
   ([Microsoft's steps](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/assign-user-or-group-access-portal)).
   Without this, anyone in your directory can get a token. You should see only the people you added.

4. **Put encrypted web traffic (TLS) in front of the program** when anyone other than you will use it
   ([Deployment](deployment.md)). The program itself speaks plain HTTP.

5. **Set the sign-in settings.** Each command asks you to paste a value from the Overview and Expose an API pages. For the
   audience, paste the Application ID URI, a space, then the client id.

    PowerShell:

    ```powershell
    $env:CC_AUTH_MODE = "entra"; $env:CC_ENTRA_TENANT_ID = Read-Host "Directory (tenant) ID"; $env:CC_ENTRA_AUDIENCE = Read-Host "Application ID URI, a space, then the client ID"
    ```

    Git Bash:

    ```bash
    export CC_AUTH_MODE=entra; read -r -p "Directory (tenant) ID: " CC_ENTRA_TENANT_ID; read -r -p "Application ID URI, a space, then the client ID: " CC_ENTRA_AUDIENCE; export CC_ENTRA_TENANT_ID CC_ENTRA_AUDIENCE
    ```

    You should be asked twice and see nothing else.

6. **Optional: also require an app role.** Skip this unless you want only holders of a role to get in. First create the role
   and assign it to your people, as the README describes under "Optional app role" in
   [What you do in Microsoft Entra, once](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#what-you-do-in-microsoft-entra-once). The role value must differ
   from `access_as_user`. Then set the value.

    PowerShell:

    ```powershell
    $env:CC_AUTH_REQUIRED_ROLES = Read-Host "App role value"
    ```

    Git Bash:

    ```bash
    read -r -p "App role value: " CC_AUTH_REQUIRED_ROLES; export CC_AUTH_REQUIRED_ROLES
    ```

    You should be asked once. A valid token without the role will get `403`.

7. **Start the program.**

    ```text
    uv run python -m cloud_crawler_appliance
    ```

    You should see a `startup` line with `"auth":true`.

8. **Check that it refuses callers without a token.** In a second window, run the health command from
   [Quick start](quick-start.md) step 5: it should show `"auth": "entra"`. Then ask `/mcp` without a token.

    PowerShell:

    ```powershell
    curl.exe -s -o NUL -w "%{http_code}" -X POST http://127.0.0.1:8080/mcp
    ```

    Git Bash:

    ```bash
    curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:8080/mcp
    ```

    You should see `401`. Programs that call the tools must request tokens for your Application ID URI followed by
    `/access_as_user`; with the suggested URI that is `api://<client id>/access_as_user`, using your client id.

Sign-in was tried once against a real directory, the owner's demo tenant, on 2026-10-26, by following the README's sandbox
runbook, [Checking sign-in against a real tenant](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#checking-sign-in-against-a-real-tenant): every expected
answer matched ([the result](https://github.com/saulpatinojr/HCW-CloudCrawler_App/issues/8#issuecomment-6409098598)).
That run did not cover HTTPS in front of the program, a token for a service, a user who is not assigned, an expired token,
a token from another tenant, signing-key rotation or the `api://` form of the audience
([Known limitations](known-limitations.md)). The design is
[ADR 0004](decisions/0004-entra-token-validation-on-api-and-mcp.md).
