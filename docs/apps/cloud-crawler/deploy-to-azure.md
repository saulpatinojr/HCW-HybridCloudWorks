# Deploy to Azure

How the owner puts Cloud Crawler on Azure Container Apps (Azure's service for running containers without managing
servers), next to its own copy of Microsoft's Azure MCP Server 3.0.0. The design is
[decision record 0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md).

> **This has been done for one development environment**, on 2026-12-26. It was updated to version 0.4.0 and then removed on 2026-12-27
> ([validation record](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)).
> Read each result before going on, and stop and ask if one differs.
>
> **Only the owner decides to apply.** No workflow runs `terraform apply`. The first deployment was run by an assistant
> session after the owner had seen the list of items and said yes. Not for production: the program still reports
> `"production": false`.

## What gets created

Terraform is a tool that reads files describing cloud resources and creates them. The files are in
`infrastructure/terraform/appliance-azure/`. With one subscription to read, they create twelve things:

| What | Why |
| --- | --- |
| A resource group and a Log Analytics workspace | A folder for everything below, and somewhere for the containers' logs (kept 30 days). |
| One Container Apps environment | The private space the two containers share. It holds these two and nothing else. |
| The container app `ca-cc-azmcp-…` | Microsoft's Azure MCP Server 3.0.0 image, unchanged, pinned by its checksum. It reads Azure. |
| The container app `ca-cc-appliance-…` | This repository's image, by its checksum. It asks the first one for readings. |
| Two managed identities | A managed identity is an identity Azure gives to a running resource, with no password or key. One per container. |
| One role assignment per subscription you list | The built-in **Reader** role for the Azure MCP identity: it can read how resources are configured, and nothing else. The appliance's identity cannot read Azure. It gets no Azure role at all, or, with `keep_records`, one: read and write in the one storage container its records are in. |
| One app registration, its service principal, its address and one role assignment in your directory | How the appliance proves to the Azure MCP container who it is. It has one application role, given to the appliance's identity only, and **no password and no certificate**. |
| Only with `keep_records = true`: one storage account, one container in it, a clean-up rule and one role assignment | Where the appliance keeps its records across a restart. Off unless you ask for it: see [Keep the records, and read on a timer](#keep-the-records-and-read-on-a-timer). |
| A second app registration, with the same parts | How people sign in to the appliance. Only the people you list can be given a token. Also no password and no certificate. |

Neither container can be reached from outside the environment, unless you open the appliance to your own address
("Use it from your computer" below). No secret is created or stored anywhere; the file
Terraform keeps about what it created (its state) holds identifiers only. With `keep_records` there is one exception to
know about, described [there](#keep-the-records-and-read-on-a-timer).

Both containers run one copy each, all the time, so they cost money while they exist. This page puts no amount on
that.

**Azure MCP Server sends usage information to Microsoft by default.** The owner decided on 2026-12-18 to leave that
on. To turn it off, add the line `azure_mcp_telemetry_enabled = false` to the file you make in step 5.

## Before you start

- **A published image.** Do "Releasing the image" in the [repository README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#releasing-the-image) and
  release a version. You need the line the release run prints under "Published image"; it starts
  `docker.io/hybridcloudworks/img-cc-appliance-app@sha256:`.
- **A sign-in registration of your own is optional.** This page creates one for the appliance. To use one you made
  yourself instead ("What you do in Microsoft Entra, once" in the
  [repository README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#what-you-do-in-microsoft-entra-once)),
  replace the `sign_in_user_object_ids` line in step 5's file with
  `appliance_auth_audience = "api://..."`, its Application ID URI. `cleanup.ps1` leaves that one alone.
- **Tools on your computer:** [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 or later, the
  [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli-windows), and git. The commands are for
  PowerShell 7.
- **Rights on your own account, in Azure.** On the subscription the resources go in you need to create resources
  and to assign roles: **Owner**, or **Contributor** together with **User Access Administrator**. On each other
  subscription the appliance may read you need only the right to assign roles: **Owner** or **User Access
  Administrator** ([Azure built-in roles](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles)).
- **Rights on your own account, in the directory (Microsoft Entra).** The deployment creates an app registration and
  gives its application role to a managed identity. Two Microsoft pages say which directory roles can do that.
  Creating a registration needs at least **Application Developer** where the directory does not let every user
  register applications
  ([Least privileged roles by task](https://learn.microsoft.com/entra/identity/role-based-access-control/delegate-by-task)).
  Granting an application role to a service principal (a managed identity is one) is supported for **Cloud
  Application Administrator** and **Application Administrator**, among others
  ([Grant an appRoleAssignment to a service principal](https://learn.microsoft.com/graph/api/serviceprincipal-post-approleassignments?view=graph-rest-1.0#permissions)).
  So **Cloud Application Administrator** covers both. **Not verified:** this was read from those pages on
  2026-12-18 and never tried, and whether a smaller role is enough for the grant (for example being the owner of
  the registration the deployment has just created) was not checked. If step 8 stops at the role assignment with an
  "insufficient privileges" message, this is the cause.

## Steps

1. **Get the current code.** In PowerShell, from your clone of the repository:

    ```powershell
    git switch main; git pull origin main
    ```

    You should see `Already up to date.` or a list of updated files.

2. **Go to the deployment folder.**

    ```powershell
    Set-Location infrastructure/terraform/appliance-azure
    ```

    You should see the prompt end in `appliance-azure`.

3. **Sign in to Azure.**

    ```powershell
    az login
    ```

    A browser opens. You should see, back in the window, a list of your subscriptions. If the directory shown is not
    the one you mean, close the list and run `az login` again, choosing the right account.

4. **Say which subscription the resources are created in.** The line asks for its id, so nothing is typed into a
   file. It is an identifier, not a secret.

    ```powershell
    $env:ARM_SUBSCRIPTION_ID = Read-Host "Subscription id to create the resources in"
    ```

    You should be asked once and see nothing else. The setting lasts until you close the window; if you come back
    later, run this step again.

5. **Write your values into `terraform.tfvars`.** That file name is ignored by git, so your ids are never
   committed. The line asks five questions, looks up your own directory id so that you
   can sign in, and writes the file. PowerShell only (the backticks are PowerShell's way
   of writing a quotation mark inside text):

    ```powershell
    $image = Read-Host "The image line from the release run (docker.io/hybridcloudworks/img-cc-appliance-app@sha256:...)"; $tenant = Read-Host "Directory (tenant) ID"; $sub = Read-Host "Id of the subscription the appliance may read"; $me = az ad signed-in-user show --query id -o tsv; $loc = Read-Host "Azure region name, as az account list-locations shows it in the Name column"; $short = Read-Host "Short code for that region in resource names (2 to 6 lower-case letters)"; @("image_ref = `"$image`"", "tenant_id = `"$tenant`"", "reader_scopes = [`"/subscriptions/$sub`"]", "sign_in_user_object_ids = [`"$me`"]", "location = `"$loc`"", "location_short = `"$short`"") | Set-Content -Encoding ascii terraform.tfvars
    ```

    You should see five questions and then nothing. Check the file with `Get-Content terraform.tfvars`: six lines, each
    a name, an equals sign and your value in quotation marks. To let the appliance read more than one subscription,
    open the file and add entries to `reader_scopes`, separated by commas, each in the form
    `"/subscriptions/` and the id and `"`. `terraform.tfvars.example` in the same folder shows the shape.

6. **Download what Terraform needs.** This fetches the two providers (the programs Terraform uses to talk to Azure
   and to your directory), at the versions the repository locked.

    ```powershell
    terraform init -input=false
    ```

    You should see `Terraform has been successfully initialized!`. Terraform will keep its record of what it created
    in a file named `terraform.tfstate` in this folder. git ignores it. **Keep that file:** changing or removing the
    deployment later needs it. It holds identifiers, not secrets.

7. **Make the plan, and read it.** A plan is the list of what Terraform would do. It changes nothing.

    ```powershell
    terraform plan -input=false -out cc.tfplan
    ```

    You should see a long list ending in `Plan: 16 to add, 0 to change, 0 to destroy.` (one more for each extra
    subscription or person you listed; 12 if you use a sign-in registration of your own). Before going on, check all of these in the list:

    - **Nothing is destroyed or changed.** The last line says `0 to change, 0 to destroy`. On a first run anything
      else is wrong.
    - **Two container apps**, `azurerm_container_app.appliance` and `azurerm_container_app.azure_mcp`, and each has
      `external_enabled = false`.
    - **The images are the ones you expect**: the appliance's `image` is the line you pasted, and the other is
      `mcr.microsoft.com/azure-sdk/azure-mcp@sha256:7928ff3246da45d07b241c66e4631dd409e60fe898e215c20af58b56730be2fa`.
    - **One kind of Azure role**: every `azurerm_role_assignment` says `role_definition_name = "Reader"`, and its
      `scope` is a subscription you listed. With `keep_records` there is one more, `Storage Blob Data Contributor`, whose
      `scope` ends in `/containers/records`.
    - **No password**: nothing in the list is named `password`, `secret` or `certificate`.

    If the command stops with an error that names one of your values (for example `image_ref must be ...`), the
    value has the wrong shape: fix that line in `terraform.tfvars` and run this step again. If anything in the list
    surprises you, stop here and ask. Nothing has been created yet.

8. **Apply the plan.** **This step creates resources that cost money, changes access on your subscriptions and
   creates an app registration in your directory.** It is undone by "Remove the deployment" below. Run it only when
   step 7 read as described.

    ```powershell
    terraform apply cc.tfplan
    ```

    You should see, after a few minutes, `Apply complete! Resources: 16 added, 0 changed, 0 destroyed.` and a list of
    outputs. If it stops with an error, read the last lines: what was created so far stays, and running steps 7 and 8
    again continues from there. An error that says you are not authorised means the rights under "Before you start"
    are missing on that subscription or in the directory.

9. **Check that both containers are running.** The two lines read the names from Terraform, so nothing is retyped.

    ```powershell
    $rg = terraform output -raw resource_group_name; $app = terraform output -raw appliance_app_name; az containerapp show --name $app --resource-group $rg -o json | ConvertFrom-Json | Select-Object -ExpandProperty properties | Select-Object runningStatus, latestRevisionName
    ```

    ```powershell
    $rg = terraform output -raw resource_group_name; $app = terraform output -raw azure_mcp_app_name; az containerapp show --name $app --resource-group $rg -o json | ConvertFrom-Json | Select-Object -ExpandProperty properties | Select-Object runningStatus, latestRevisionName
    ```

    You should see `Running` and a revision name for each. If a column comes back empty, look at the app in the
    [Azure portal](https://portal.azure.com/) under Container Apps instead. If a container keeps restarting, read
    its log:

    ```powershell
    $rg = terraform output -raw resource_group_name; $app = terraform output -raw azure_mcp_app_name; az containerapp logs show --name $app --resource-group $rg --tail 50
    ```

10. **Write down what you saw.** Add a section to `VALIDATION.md` in a pull request: the date, the image line, and
    what steps 8 and 9 printed. Leave out your own ids.

## What this page cannot check yet

The decision record lists five things the first deployment has to show
([decision record 0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md), "Validation"): the
Azure MCP container answers `200` on `/health`; a call to it without a token answers `401`; the appliance's
`/api/health` reports `azureConnectivity: http-managed-identity`; one collection run returns evidence read through
the managed identity; and the same run with Reader removed records error codes and writes no evidence.

The deployment of 2026-12-26 showed the first four, and a signed-in person then used it from their
own computer. The fifth, the run with Reader removed, has not been done.

Two worries from before the first deployment did not come true: the Azure MCP container honoured its arguments, and it
did not redirect its callers to HTTPS. Two things to know:

- **If a later version does redirect** (status `307` in its log or in the appliance's errors),
  add the line `azure_mcp_disable_https_redirection = true` to `terraform.tfvars`, run steps 7 and 8 again, and
  record it as an amendment to the decision record.
- **Docker Hub limits pulls made without signing in**, and Azure pulls the appliance image that way. One copy that
  rarely restarts makes a refusal unlikely, not impossible.

## Use it from your computer

The appliance starts closed. This opens it to your own public address and to nobody else; you still sign in
([decision record 0009](decisions/0009-the-appliance-may-be-opened-to-listed-addresses.md)). PowerShell 7, from the same folder:

1. **Add your address.** This looks it up and adds one line to `terraform.tfvars`:

    ```powershell
    Add-Content terraform.tfvars "`nappliance_allowed_ip_ranges = [`"$(Invoke-RestMethod https://api.ipify.org)/32`"]"
    ```

2. **Plan and apply**, as in steps 7 and 8 above. The plan should say `3 to add, 1 to change, 0 to destroy`.
3. **Open the web page** (version 0.3.0 or later). This prints its address:

    ```powershell
    terraform output -raw web_page
    ```

    Open it in your browser, choose **Sign in with Microsoft**, then **Read Azure now**. You should see how many
    recommendations, policies and retirements Azure reported; since version 0.4.0, also what is in your
    resource groups.
4. **Or use the command** to read your subscription. You need [uv](https://docs.astral.sh/uv/), a program that runs
   Python scripts:

    ```powershell
    uv run ../../../scripts/cloud_crawler.py read
    ```

    Your browser opens once: choose your account. You should see your resource groups, Azure Advisor's recommendations
    and the policies that apply. Use `tools` instead of `read` to list everything else it can be asked.

This needs the sign-in registration this page creates; it does not combine with one you made yourself.

If it later says `Refused (403)`, your internet address changed: put the new one in that line, then plan and apply again.
To close the appliance, remove the line, then plan and apply.

## Keep the records, and read on a timer

*Since version 0.4.0. Both are off until you turn them on. One development deployment used both on
2026-12-27: it read Azure by itself, and what it had read was still there after a restart.*

- **`keep_records`** keeps decisions, answers, results and readings across restarts and updates, in a storage account of the
  deployment's own.
- **`read_every_hours`** reads your subscriptions by itself every so many hours and checks every accepted decision.

> **Know these before you start.**
>
> - Turning `keep_records` on restarts the appliance, and it **starts with no records**: what it had was in memory only.
> - Turning it off again **deletes the storage account and the records in it**. So does changing `environment`,
>   `location`, `location_short` or `tenant_id`, because the account is named after them.
> - Before any of these, save your decisions to files on the web page: **Decisions**, **Save to a file**
>   ([Using the web page](using-the-web-page.md#look-after-your-decisions)).

PowerShell 7, from the same folder:

1. **Check your version.** The `image_ref` line in `terraform.tfvars` must name version 0.4.0 or later, and the code in
   this folder must be that new too (step 1 of "Steps"). An older image ignores both settings and keeps nothing.
2. **Save your decisions to files** on the web page, if there are any.
3. **Add the lines you want** to `terraform.tfvars`:

    ```powershell
    Add-Content terraform.tfvars "`nkeep_records = true`nread_every_hours = 12"
    ```

    Choose less than 24 hours: a reading counts for 24 hours, so with more in between the rules say "Not known" until the
    next one. The most Terraform accepts is 168, a week.

4. **Plan and apply,** as in steps 7 and 8 above. On a running deployment the plan should say
   `4 to add, 1 to change, 0 to destroy`, or `1 to change` when you add only the timer. Stop if it destroys anything.
5. **Wait a few minutes.** Azure can take some minutes to let the appliance's identity into the new storage account. The
   appliance keeps trying for a minute and a half, and is then started again by Azure, so a few restarts right after this
   change are normal.
6. **Check it.** Open `/api/health` on the appliance's address. Under `ledger` you should see `"kept": "azure-storage"` and
   `"saveFailed": false`. On the web page, **Settings** shows both.
7. **Open your decisions from the files again:** **Decisions**, **Add a decision**, **Or open a decision saved as a file**.

About the storage account:

- **Nobody opens it with a key.** Keys and access links (SAS) are switched off. Every request needs the identity of someone
  with a role on it; the deployment gives that to the appliance only. People who already have a data role higher up, for
  example on the subscription, can read it too.
- **It has a public network address.** This kind of Container Apps environment has no private network of its own, so the
  appliance reaches it that way. The identity is what protects it
  ([decision record 0011](decisions/0011-the-records-can-be-kept-and-azure-read-on-a-timer.md)).
- **Older versions of the records stay for a week,** in case something has to be undone.
- **Keep `terraform.tfstate` private.** Going by its source code, Terraform's Azure provider (4.81.0) asks for the account's
  keys when it reads the account, and would write them into that file. They are switched off, so they open nothing while
  the setting stays as it is.
- It costs money while it exists, like the rest. This page puts no amount on that.

## Change or roll back

- **A new version of the image.** Change the `image_ref` line in `terraform.tfvars` to the new release's line, then
  run steps 7 and 8. The plan should say `1 to change`, or `2 to change` when
  you move an opened appliance from before 0.3.0 with the current deployment code: that also adds the web page's address
  to the sign-in registration. The records are emptied, unless you keep them (`keep_records`). An older version refuses to
  start on records written by a newer one that stores them in another form; then go back to the newer version.
- **Switch the hosted connection off without removing anything.** That is one setting on the appliance,
  `CC_AZMCP_MODE=off`. The deployment code always sets `http`, so this is a manual change in the portal that the
  next apply would put back; use it to stop collection quickly, not as a lasting state.
- **Remove the deployment.** **This deletes everything this page created, including the app registrations and the
  role assignments, and cannot be undone** (running the steps again creates new ones with new ids). In PowerShell 7,
  from the same folder on the same computer, signed in with `az login`, first see what it would remove:

    ```powershell
    ./cleanup.ps1 -Preview
    ```

    You should see the list of items, then `Preview only: nothing was removed.` Then remove them:

    ```powershell
    ./cleanup.ps1
    ```

    It asks you to type the resource group's name. It also empties the app registrations out of the directory's recycle
    bin, where they would otherwise stay for 30 days, and asks Azure and Microsoft Entra whether each item is gone. You
    should see `All 16 items are gone.` (19 if you opened it to your computer; 4 more with `keep_records`). The kept
    records are deleted with the rest; Azure may let an administrator recover the deleted storage account for up to 14
    days ([Microsoft Learn](https://learn.microsoft.com/azure/storage/common/storage-account-recover)), but do not
    count on it. Allow up to half an hour: Azure takes long to remove the Container Apps environment. If it stops part-way, run it again: it finishes the rest. The published image is
    not affected: it stays on Docker Hub.

See also [Deployment](deployment.md) for a lab server, [Configuration](configuration.md) for every setting, and
[Known limitations](known-limitations.md).
