# Deploy on Azure

This page builds NetworkEyes in your own Azure subscription, and removes it again. Two PowerShell scripts do the work:
`deploy.ps1` builds, `cleanup.ps1` removes. Everything that can live in one resource group does, so you can see it all
in one place and delete it in one go.

You run the scripts from your own computer. GitHub never signs in to your Azure, and the App repository holds no Azure
password or key. To run the images somewhere else, read [Deploy and operate](deploy-and-operate.md) instead.

!!! warning "Costs start when the resources exist"
    The resources cost money from the moment they are created until you run the clean-up. With light use, expect
    roughly 55 to 65 US dollars a month, plus what the AI model is used for. That is an estimate made in December 2026
    for the Central US region, not a bill; check your own region in the
    [Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/).

## What you need first

**On your computer** (Windows shown; each link has the other systems):

| Tool | What it is for | Install |
| --- | --- | --- |
| [PowerShell 7.4 or later](https://learn.microsoft.com/powershell/scripting/install/installing-powershell) | Runs the two scripts. The Windows PowerShell 5.1 that comes with Windows is too old | `winget install Microsoft.PowerShell` |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | Signs you in to Azure | `winget install Microsoft.AzureCLI` |
| [Terraform](https://developer.hashicorp.com/terraform/install) | Creates the resources from a written list | `winget install Hashicorp.Terraform` |
| [cosign](https://docs.sigstore.dev/cosign/system_config/installation/) | Proves the images were built by this project | `winget install Sigstore.Cosign` |
| [Git](https://git-scm.com/downloads) | Downloads the code | `winget install Git.Git` |

Open a new PowerShell 7 window after installing, so that it finds the new tools.

**In Azure:**

- the **Owner** role on the subscription you build in, and on every other subscription NetworkEyes will read, because
  the build gives the app's identity a role on each;
- a Microsoft Entra role that can register an application and grant consent for it, such as
  [Cloud Application Administrator](https://learn.microsoft.com/entra/identity/role-based-access-control/permissions-reference#cloud-application-administrator).

## Build it

All commands are for PowerShell 7.

1. Download the code and go to the deployment folder:

    ```powershell
    git clone https://github.com/saulpatinojr/HCW-NetworkEyes_App.git
    cd HCW-NetworkEyes_App/infrastructure/terraform/appliance-azure
    ```

2. Sign in to the tenant (your organization's Microsoft Entra directory) that owns the subscription.
   Its id is in the [Azure portal](https://portal.azure.com/) under **Microsoft Entra ID**, **Overview**, **Tenant ID**.
   Replace everything between the quotes, the angle brackets included:

    ```powershell
    az login --tenant "<your tenant id>"
    ```

3. Make your own settings file. Git ignores it, so your details stay on your computer:

    ```powershell
    Copy-Item terraform.tfvars.example terraform.tfvars
    notepad terraform.tfvars
    ```

    | Setting | What to put there |
    | --- | --- |
    | `subscription_id`, `tenant_id` | Where to build. `az account list --output table` shows both |
    | `environment`, `location`, `location_short` | They shape the names, for example `demo`, `centralus` and `cus`. `environment` is 2 to 5 lower-case letters or digits and starts with a letter. Change `location_short` together with `location` |
    | `scope_ids` | What NetworkEyes may read, as a list: `["/subscriptions/<subscription id>"]`. Add `/resourceGroups/<name>` to an entry to limit it to one resource group. It gets `Reader` on each |
    | `user_object_ids` | Who may sign in. Your own id: `az ad signed-in-user show --query id --output tsv` |
    | `monthly_budget`, `alert_emails` | Azure sends an email at 80 and 100 percent of this amount. It warns; it does not stop anything |
    | `ai_enabled` | `false` leaves out the AI model. Discovery and the rule checks still work; AI analysis, reports and chat do not |

4. See the full list first. This creates nothing:

    ```powershell
    ./deploy.ps1 -Version 0.9.2 -PlanOnly
    ```

    You should see `Image signatures: verified`, a table of about 39 items, and
    `Plan only: nothing was created.` If it says that an Azure service is not switched on, run the command it prints
    and try again. Use version 0.9.2 or later; the script refuses older ones.

5. Build it:

    ```powershell
    ./deploy.ps1 -Version 0.9.2
    ```

    It shows the list again and asks you to type the resource group's name. When it is done it prints `Ready:` with
    the web address.

6. Open that address and sign in with Microsoft, using an account listed in `user_object_ids`. If that fails, use the
   local administrator: the script prints that sign-in address and the name of the file that holds its password.

!!! danger "Keep the folder, and keep it private"
    Do not delete the folder until you have cleaned up. It holds `terraform.tfstate`, the file that remembers what was
    built. That file and the administrator password file contain secrets: never commit, email or share them.

## What gets built

Most names follow one pattern, `<type>-ne-appliance-<environment>-<region>-01`; the apps, the job, the vault and the
storage account use shorter forms. Names that must be unique in all of Azure end in four random characters.

| In the resource group `rg-ne-appliance-demo-cus-01` | What it does |
| --- | --- |
| Two [Container Apps](https://learn.microsoft.com/azure/container-apps/overview) and their environment | The website, which is public, and the API, which only the website can reach |
| A Container Apps job | Prepares the database, once per deployment |
| Azure Database for PostgreSQL | Stores assessments, users and settings |
| Key Vault | Holds the generated passwords and keys |
| Storage account | Holds reports and uploads |
| Azure OpenAI with one model | AI analysis, reports and chat, when `ai_enabled` is `true` |
| Managed identity | The app's own Azure sign-in. It has no password |
| Log Analytics workspace, and a budget when `alert_emails` is filled in | Logs, and the cost emails |

Two things cannot sit in a resource group: the **app registration** in Microsoft Entra ID (what lets people sign in)
and the **Reader** role on the subscriptions being assessed. The clean-up removes both.

**There is no client secret.** The app registration trusts the managed identity instead, through a
[federated credential](https://learn.microsoft.com/entra/workload-id/workload-identity-federation-config-app-trust-managed-identity).
Nothing expires, and it works in tenants that forbid application secrets.

## Remove it

!!! warning "This deletes your assessments and reports for good"
    Download any report you want to keep first.

1. In the same folder, sign in again if it has been a while (`az login --tenant "<your tenant id>"`), then see what would go. This removes nothing:

    ```powershell
    ./cleanup.ps1 -ListOnly
    ```

2. Remove it. The script asks you to type the resource group's name, takes about half an hour, and checks at the end
   that nothing is left:

    ```powershell
    ./cleanup.ps1
    ```

If it stops part-way, run it again. It touches only this deployment: the resource group must carry the labels that
`deploy.ps1` put on it. It also deletes for good the things Azure would otherwise keep for days in a recycle bin (the
Key Vault, the AI account, the log workspace and the app registration), so the names are free again.

Two traces expire on their own. Neither costs anything or gives anyone access:

- Microsoft Entra ID keeps a record of the deleted managed identity for 30 days.
- A deleted database can be restored for five days.

To change the environment name, the region or the subscription, clean up first and then build again. The scripts refuse
otherwise, because the old deployment would keep running, unseen and billed.

## Know the limits

This is a demo-sized build, not a production design:

- one copy of each app, so a restart is a short outage;
- the database has no private network: any address inside Azure can reach it, including other customers', and
  only the password protects it;
- the website, the API and the database job share one managed identity;
- the [image-update check](deploy-and-operate.md#4-learn-about-newer-builds-the-image-update-check) is switched off.

**What has been tried.** In December 2026 the deployment was built in a real subscription with version 0.9.1, used
(local administrator sign-in, network scan, diagrams, AI chat, a report), and removed. The first
clean-up missed the deleted AI account and the budget; both were then removed, and 0.9.2 has the fix. On
2026-12-27 it was built again with 0.9.2 under the same names, and a person signed in with Microsoft without any client
secret. That build was removed as well,
and a check of Azure and Entra afterwards found only the managed identity record. What is left to do before this is more than a demo is in
[`TODO.md` T-750](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/TODO.md).
