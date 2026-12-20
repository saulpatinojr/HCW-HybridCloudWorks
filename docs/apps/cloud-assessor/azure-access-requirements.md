# Azure access requirements

The appliance reads a client's Azure estate and changes nothing in it. This
page lists the access it needs, how it signs in, and what is still waiting
for the owner. The lab edition needs no Azure access at all, so nothing here
applies to it.

!!! warning "Still open: R-002"
    No Azure subscription has been set aside yet for developing and testing
    the collectors, and no read-only access has been granted for it. This is
    blocker R-002 in the App's
    [REVIEW.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-002--read-only-access-to-the-azure-assessment-target-is-not-provisioned),
    and the owner decided on 2026-12-20 to leave it open. Until it is
    resolved, the collectors are tested only against made-up sample data,
    the Azure field names they read stay marked `[VERIFY]`, and nothing on
    this page has been seen working against a real subscription.

## Two read-only roles

Azure splits what the assessment reads across separate permissions, so one
role is not enough
([TODO.md T-011](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-011--define-the-azure-credential-handling-standard)):

| Role | What it lets the appliance read | Microsoft Learn |
| --- | --- | --- |
| `Reader` | Every resource's settings, through Azure Resource Graph | [Azure built-in roles: Reader](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles#reader) |
| `Cost Management Reader` | Cost data, budgets and anomaly alerts | [Azure built-in roles: Cost Management Reader](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles/management-and-governance#cost-management-reader) |

!!! note "A point to check when R-002 is provisioned"
    The App's R-002 and T-011 say `Reader` alone does not grant cost data,
    which is why the second role is assigned. Microsoft Learn's
    [Cost Management scopes page](https://learn.microsoft.com/azure/cost-management-billing/costs/understand-work-scopes#azure-rbac-scopes)
    (read 2026-12-20) lists `Reader` as able to read cost analysis and
    budgets at subscription and resource-group scope. Assigning both roles
    is safe either way; whether the second one is strictly needed has not
    been tested against a real subscription.

The Terraform gives both roles to the appliance's identity on each entry of
`scope_ids`, and on nothing else
([`main.tf`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/infrastructure/terraform/appliance-azure/main.tf),
resources `azurerm_role_assignment.reader` and `.cost_reader`). Without
`Cost Management Reader` the appliance still runs; the cost criteria may
stay `unknown` (see the note below on what `Reader` can already read).

A third permission would be needed later: **Microsoft Graph** reads for the
Zero Trust identity criteria (for example the `Directory.Read.All`
application permission). Graph is granted separately from both roles above,
it is not built in this version, and those criteria stay `unknown`
([TODO.md T-033](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-033--microsoft-graph-reads-for-the-identity-posture-criteria)).

## What the appliance may read: the scope allow-list

The appliance reads only what `CA_SCOPES` names. Each entry is a whole
subscription or one resource group, for example (placeholder id)
`/subscriptions/00000000-0000-0000-0000-000000000001`. The query is built
from that list, and every resource id that comes back is checked against it
([`collectors/scope.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/collectors/scope.py)).

Version 1 does **not** walk management groups or a whole tenant (owner
decision of 2026-12-20,
[TODO.md T-027](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-027--implement-azure-scope-enumeration-and-the-identity-collector)).
To assess several subscriptions, list each one.

## How it signs in: a managed identity, never a secret

The owner decided that the appliance uses a managed identity only
([TODO.md T-011](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-011--define-the-azure-credential-handling-standard)).
A managed identity is an identity Azure gives to a resource, so there is no
password or key for anyone to store, rotate or leak
([What are managed identities?](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview)).

- **In Azure,** Terraform creates a **user-assigned** managed identity and
  sets its client id as `AZURE_CLIENT_ID` on the Container App. The appliance
  then signs in with `ManagedIdentityCredential`
  ([`identity.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/identity.py)).
- **On a developer's computer,** `AZURE_CLIENT_ID` is left unset and the
  appliance uses the person's own `az login` session instead (a narrowed
  `DefaultAzureCredential`).
- **Refused at startup:** if any of `AZURE_CLIENT_SECRET`,
  `AZURE_CLIENT_CERTIFICATE_PATH`, `AZURE_USERNAME`, `AZURE_PASSWORD` or
  `AZURE_TENANT_ID` is set, the appliance stops before doing anything. These
  are the signs of a password-style sign-in, and the rule is that there is no
  fallback to one. CI also fails if `ClientSecretCredential` appears anywhere
  in the code.

## Who may call the appliance: Microsoft Entra ID sign-in

This is about people and programs reading the appliance's results, not
about the appliance reading Azure. The owner decided on 2026-10-24 (R-009)
that results need a Microsoft Entra ID access token. With
`CA_AUTH_ENABLED=true`, every route except the health check needs one, and
the appliance checks it against the tenant's public signing keys, so it holds
no secret for this either. With `auth_enabled = true`, Terraform creates the
app registration, its `Assessment.Read` app role and its `access_as_user`
scope. Sign-in is off by default, and it has been tested only with locally
made keys, not against a real tenant. The settings, the Terraform inputs and
the owner's sandbox test steps are in the App's
[README, "Sign-in (Microsoft Entra ID)"](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/README.md#sign-in-microsoft-entra-id).

The Terraform also refuses to plan an appliance that is reachable from the
internet without sign-in, unless `external_enabled = false` keeps it private.

## What the owner still has to provide (R-002)

From R-002 and [T-027](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-027--implement-azure-scope-enumeration-and-the-identity-collector) (item 4), for the person who owns the target tenant:

1. A non-production subscription to develop and test against.
2. `Reader` and `Cost Management Reader` on it for the identity the
   collectors will run as.
3. A decision on how that identity signs in for testing. Workload identity
   federation (a sign-in that trusts another system's token, with no stored
   secret) is preferred over a client secret.
4. Whether Microsoft Graph permissions are included, which the identity
   criteria need later.

Nothing is applied by an agent: `terraform apply` is always an owner step
after review.
