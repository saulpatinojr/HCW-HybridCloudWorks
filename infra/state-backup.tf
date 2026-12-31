# =============================================================================
# state-backup.tf: where the daily backup copy of the Terraform state goes
# =============================================================================
#
# Terraform's state is its record of everything it manages. It lives in HCP
# Terraform (HashiCorp's hosted service), in the workspaces `hcw-azure`
# (infra/) and `hcw-lab` (infra-lab/), and it stays there. This is a BACKUP
# COPY only: no Terraform run reads it, and no backend block names it. The
# job that writes it is .github/workflows/terraform-state-backup.yml, and how
# to restore from it is docs/runbooks/terraform-state-backup.md.
#
# STATE HOLDS SECRET VALUES IN PLAIN TEXT, so whoever can read this container
# can read those secrets.
#
# WHY THE LAB BACKUP ACCOUNT, and not an account of its own. The account in
# lab-hybrid-backups.tf already has everything a copy of the state needs: no
# public blob access, no account keys (Entra sign-in only), versioning, 35 days
# of soft delete (a deleted blob can still be brought back), a second region,
# prevent_destroy, and every read, write and delete logged. GitHub's own
# runners can also reach it, whose addresses change on every run; the site's
# two accounts sit behind a firewall that a job must open first, with a right
# to change the account. A second account would repeat all of it for a few
# megabytes. The lab host cannot reach this container: its grant is on
# `host-backups` alone.
#
# WHY NO IMMUTABILITY POLICY here, when `host-backups` has one. The rule
# below deletes copies after 90 days, and Microsoft says a lifecycle delete
# "won't work with any blob in an immutable container"
# (learn.microsoft.com/azure/storage/blobs/lifecycle-management-overview).
# Copies of every secret would then pile up for good. What protects a copy
# instead is the writer's role (HCW State Backup Writer, oidc.tf): it can add
# a new blob and can do nothing to one that exists, not even read it.
resource "azurerm_storage_container" "terraform_state" {
  #checkov:skip=CKV2_AZURE_21:Blob read, write and delete logging is on for this account via azurerm_monitor_diagnostic_setting.lab_hybrid_backups_blob. docs/security/scanner-triage.md#checkov
  name                  = "terraform-state"
  storage_account_id    = azurerm_storage_account.lab_hybrid_backups.id
  container_access_type = "private"

  lifecycle {
    prevent_destroy = true
  }
}

# Copies are kept 90 days. With versioning on, deleting a blob turns it into a
# previous version, so the second action is what removes it; then the
# account's 35 days of soft delete start. A copy is really gone about 125 days
# after it was written.
#
# An account has ONE management policy. A rule for `host-backups` would be a
# second `rule` block here, never a second resource. The prefix keeps this
# rule off `host-backups`.
resource "azurerm_storage_management_policy" "lab_hybrid_backups" {
  storage_account_id = azurerm_storage_account.lab_hybrid_backups.id

  rule {
    name    = "expire-terraform-state-copies"
    enabled = true

    filters {
      prefix_match = ["${azurerm_storage_container.terraform_state.name}/"]
      blob_types   = ["blockBlob"]
    }

    actions {
      base_blob {
        delete_after_days_since_modification_greater_than = 90
      }
      version {
        delete_after_days_since_creation = 90
      }
    }
  }
}
