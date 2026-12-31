# Terraform state backup: the daily copy, and how to restore from it

Terraform is the tool that builds this estate from code. Its **state** is its
record of everything it manages: which Azure resource belongs to which line of
code. Without it Terraform would try to build everything a second time.

The state lives in HCP Terraform (HashiCorp's hosted service), in two
workspaces: `hcw-azure` for the site
([`infra/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/infra))
and `hcw-lab` for the lab server
([`infra-lab/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/infra-lab)).
**It stays there.** This page is about a spare copy, made once a day in Azure
Storage, for the day a workspace is lost, or HCP Terraform is lost for good.
Terraform never runs against the copy.

**The state holds secret values in plain text.** Treat a copy like a list of
passwords: never paste it anywhere, and delete it from your computer when you
are done.

## How it works

| Part | What it is |
| --- | --- |
| When | Daily at 07:53 UTC, by [`terraform-state-backup.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/terraform-state-backup.yml). It can also be started by hand |
| What it reads | The current state of each workspace, with the `TFC_TOKEN` secret, through HashiCorp's [state versions API](https://developer.hashicorp.com/terraform/cloud-docs/api-docs/state-versions). The state is held in memory only |
| Where it goes | The private container (a folder in a storage account) `terraform-state` in the account `stlabhybridprodcus01`, as `hcw-azure/<time>-serial-<number>.tfstate` and the same under `hcw-lab/`. The **serial** is a counter that goes up each time the state changes |
| How it is checked | It must be a whole Terraform state with the serial HCP Terraform named. Azure then works out a checksum of what it stored, and that must match ([Put Blob](https://learn.microsoft.com/rest/api/storageservices/put-blob)) |
| Who can write | One Azure identity, used by this workflow alone. It can add a new copy, and cannot read, list, change or delete one. No password is stored for it |
| How long a copy lives | 90 days, then Azure deletes it. A deleted copy can still be brought back for 35 days ([soft delete](https://learn.microsoft.com/azure/storage/blobs/soft-delete-blob-overview)), so it is really gone after about 125 days |
| When it fails | The run is red, and one issue titled "Terraform state backup: the daily copy to Azure Storage failed" is opened. The next good run closes it |

**Why this storage account.** `stlabhybridprodcus01` already keeps the lab
server's backups. It has no public access and no account keys, keeps deleted
files for 35 days, holds a second copy in another region and logs every read,
write and delete. The lab server can only reach its own container. Its network
address is open to the internet, because the lab server and GitHub's runners
have no fixed place to call from, so an Azure sign-in with a role is what
protects it. The other choice was a second account built the same way, kept
apart from the lab; it would guard the state no better against someone
without a sign-in, and is easy to move to later.

**Why the copies are not locked.** Azure can lock a container so that nothing
in it can be deleted for a set time. Microsoft says the automatic 90-day
delete
[does not work in a locked container](https://learn.microsoft.com/azure/storage/blobs/lifecycle-management-overview),
so old copies of every secret would stay for good. The workflow's identity
cannot delete anyway. An administrator of the subscription still can.

## Switch it on (once)

The pull request that added this is harmless on its own: the backup is skipped
until step 7. Commands are PowerShell, one line each, from the repository's top
folder on an up-to-date `main`, signed in with `az login` as Owner of the
Application subscription (`sub-app-site-prod-cus`).

1. **Create the GitHub environment.** An environment is a named gate a job
   must pass to get a sign-in. Do this first, because GitHub makes a missing
   one [with no protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
   the first time a job names it. Open
   [the repository's environments](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments),
   click **New environment**, type `terraform-state-backup`, click
   **Configure environment**, and set:
   - **Required reviewers**: not ticked (a daily run cannot wait for a person).
   - **Allow administrators to bypass configured protection rules**: not ticked.
   - **Deployment branches and tags**: **Selected branches and tags**, then
     **Add deployment branch or tag rule**, type **Branch**, pattern `main`.

   Save, then check it:

   ```powershell
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/environments/terraform-state-backup/deployment-branch-policies --jq '.branch_policies[].name'
   ```

   Success is one line, `main`. `HTTP 404` means the environment does not
   exist yet; no line means the branch rule was not saved.

2. **Create the Azure role.** Terraform may give out roles but not invent
   them, so this script does. It also refreshes the other custom roles, which
   changes nothing in them.

   ```powershell
   pwsh scripts/bootstrap-roles.ps1
   ```

   Success is a table at the end with a row `HCW State Backup Writer`. If it
   says a subscription id is a placeholder, run `az login` again and repeat.

3. **Allow the grant.** In
   [the workspace's variables](https://app.terraform.io/app/hcw/workspaces/hcw-azure/variables),
   click **Add variable**, category **Terraform variable**, key
   `state_backup_writer_enabled`, value `true`, **HCL** ticked, **Sensitive**
   not ticked, and save. Do not do this before step 2: a plan that looks for a
   missing role hangs.

4. **Apply.** *This step changes Azure.* On
   [the workspace's runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs),
   discard the run the merge started if it is still waiting (it was planned
   before step 3), then click **New run**, **Plan and apply**. The plan should
   create six things for this and delete nothing:
   - `azurerm_storage_container.terraform_state`
   - `azurerm_storage_management_policy.lab_hybrid_backups`
   - `azurerm_user_assigned_identity.github_state_backup`
   - `azurerm_federated_identity_credential.github_state_backup_env`
   - `azurerm_federated_identity_credential.github_state_backup_env_immutable`
   - `azurerm_role_assignment.github_state_backup_writer[0]`

   Changes other pull requests declared may be there too.
   [`tfc-plan-check.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/tfc-plan-check.yml)
   says whether anything is unexpected. Confirm only when it is green.

5. **Give GitHub the identity's name.** This is an identifier and not a
   password; it is kept as a secret so that public logs hide it.

   ```powershell
   gh secret set STATE_BACKUP_CLIENT_ID -R saulpatinojr/HCW-HybridCloudWorks --body (az identity show -g rg-web-site-prod-cus -n id-site-github-statebackup-prod-cus-01 --query clientId -o tsv)
   ```

   Success is `Set Actions secret STATE_BACKUP_CLIENT_ID`. An error from `az`
   that the resource was not found means step 4 has not been applied.

6. **Wait ten minutes.** A new role can take
   [up to 10 minutes](https://learn.microsoft.com/azure/role-based-access-control/troubleshooting)
   to work.

7. **Switch it on and try it.**

   ```powershell
   gh variable set TF_STATE_BACKUP_ENABLED -R saulpatinojr/HCW-HybridCloudWorks --body true; gh workflow run terraform-state-backup.yml -R saulpatinojr/HCW-HybridCloudWorks --ref main
   ```

   Open [the workflow's runs](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/terraform-state-backup.yml).
   Success is a green run whose summary has an `OK` line for `hcw-azure` and
   one for `hcw-lab`, and ends "All 2 copies stored and verified."

To switch it off, set the same variable to `false`.

## When a run fails

The run's summary names the workspace and the reason.

| It says | Do this |
| --- | --- |
| `HCP Terraform answered 401` | The token has expired or was replaced. Make a new one and save it as `TFC_TOKEN` ([how](../security/credential-rotation-schedule.md)) |
| `HCP Terraform answered 403` or `404` | The token may not read this workspace's state. A user token of the owner can; a team token needs the permission "read state versions" |
| `Azure Storage answered 403` | The role is missing. Check steps 2 to 4 above |
| `Azure Storage answered 404` | The container is not there. Do step 4 |
| `The state holds no resources` | Look at the workspace in HCP Terraform before anything else: its state is empty |
| The step **Sign in to Azure** fails | `STATE_BACKUP_CLIENT_ID` is missing or wrong (step 5), or the environment has another name (step 1) |
| `no answer`, `429` or `5xx` | The service was busy for all three tries. Start the workflow again |

## Restore

**If HCP Terraform is only down for a while, do nothing.** The site does not
need it to run; only changes to the estate wait.

**If HCP Terraform is gone for good,** the newest copy is what makes a way out
possible. Do steps 1 to 3 below to check that you can read it, then step 5,
and tell the session. Moving Terraform to another home is described in
[Terraform from GitHub](terraform-github-cutover.md), but the step that would
start it from a copy in Azure is **not written yet**, so do not improvise it.

**If a workspace's state is damaged or missing, use HCP Terraform's own
history first.** It keeps
earlier versions of the state, and a rollback there is safer than anything
below ([HashiCorp: workspace state](https://developer.hashicorp.com/terraform/cloud-docs/workspaces/state)):
open
[the states of `hcw-azure`](https://app.terraform.io/app/hcw/workspaces/hcw-azure/states)
or [of `hcw-lab`](https://app.terraform.io/app/hcw/workspaces/hcw-lab/states).

Use the copy only when that history is gone. The lines below are for
`hcw-azure`; for the lab, write `hcw-lab` in steps 2 and 3 and `infra-lab` in
step 4. Use one PowerShell window for all of it.

1. **Let yourself read the copies.** Being Owner of the subscription does not
   include reading stored files, so this adds it. The reading is logged.

   ```powershell
   $scope = (az storage container-rm show --storage-account stlabhybridprodcus01 -g rg-lab-hybrid-prod-cus -n terraform-state -o json | ConvertFrom-Json).id; az role assignment create --role "Storage Blob Data Reader" --assignee-object-id (az ad signed-in-user show --query id -o tsv) --assignee-principal-type User --scope $scope -o none
   ```

   Success prints nothing. Wait ten minutes.

2. **List the newest ten.** The date and the serial are in the name.

   ```powershell
   az storage blob list --account-name stlabhybridprodcus01 --container-name terraform-state --prefix hcw-azure/ --auth-mode login -o json | ConvertFrom-Json | Sort-Object name | Select-Object -Last 10 name
   ```

   `AuthorizationPermissionMismatch` means the role from step 1 is not
   working yet: wait and repeat.

3. **Download the newest one and check it.** *From here until step 5 a file
   full of secrets is on your computer.* For an older copy, set `$blob` to its
   name from step 2.

   ```powershell
   $blob = (az storage blob list --account-name stlabhybridprodcus01 --container-name terraform-state --prefix hcw-azure/ --auth-mode login -o json | ConvertFrom-Json | Sort-Object name | Select-Object -Last 1).name; az storage blob download --account-name stlabhybridprodcus01 --container-name terraform-state --name $blob --file "$env:TEMP\hcw-restore.tfstate" --auth-mode login -o none; $blob; (Get-FileHash "$env:TEMP\hcw-restore.tfstate" -Algorithm SHA256).Hash.ToLower()
   ```

   Compare the last line with the `sha256` in the summary of the run of that
   day. They must be the same.

4. **Put it back.** *This replaces the workspace's state.* Ask for help first
   if you have never done it. The workspace must exist in HCP Terraform, with
   no run waiting.

   ```powershell
   terraform login; terraform -chdir=infra init; terraform -chdir=infra state push "$env:TEMP\hcw-restore.tfstate"
   ```

   Success prints no error. Terraform refuses if the workspace already holds
   a newer state or one from somewhere else
   ([HashiCorp: `state push`](https://developer.hashicorp.com/terraform/cli/commands/state/push)).
   That refusal is protecting you: do not add `-force`; look at what the
   workspace holds first. Afterwards start a plan. A plan that wants to
   create most of the estate means the wrong state is there: do not confirm it.

5. **Clean up, always.** It deletes the file and takes your read right away.

   ```powershell
   Remove-Item "$env:TEMP\hcw-restore.tfstate"; az role assignment delete --role "Storage Blob Data Reader" --assignee (az ad signed-in-user show --query id -o tsv) --scope $scope
   ```

**Not rehearsed yet.** The steps were written from the documentation linked
above and have not been run. The first good daily run proves that copies are
made; only trying steps 1 to 3 and 5 proves that one can be read back.

## What it costs

A few cents a month at most. At 5 MB for each state, 125 days of both is about
1.3 GB, and Cool storage with a second region is USD 0.02 a GB a month in
Central US; the 60 writes a month add about USD 0.001. Prices are from
Microsoft's [retail prices API](https://learn.microsoft.com/rest/api/cost-management/retail-prices/azure-retail-prices),
read 2026-12-31. The real size of the states was not read, so 5 MB is a guess;
at ten times that it is still about USD 0.25 a month.
