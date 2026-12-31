- **Terraform: a backup copy of its state is made every day, once the owner switches it on.** The state is
  Terraform's record of everything it manages, and it stays in HCP Terraform. A scheduled workflow copies it for
  both workspaces into a private container in Azure Storage, checks each stored copy, keeps copies for 90 days and
  opens an issue when a day fails. Its Azure identity can add a copy and cannot read, change or delete one. The
  [runbook](docs/runbooks/terraform-state-backup.md) has the steps to switch it on and to restore from a copy.
