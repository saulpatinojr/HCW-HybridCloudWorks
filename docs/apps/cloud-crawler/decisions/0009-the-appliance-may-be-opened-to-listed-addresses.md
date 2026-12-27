# 0009. The appliance may be opened to listed public addresses, and people sign in with a client of its own

- **Status:** Accepted
- **Date:** 2026-12-26
- **Owners:** Hybrid Cloud Works owner (saulpatinojr)
- **Issue:** none. The owner asked for it on 2026-12-26, in a working session: "open it and make it work from my ip".

## Context

[Decision record 0008](0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md) (decision 1.5) kept the deployed
appliance internal: only the other container in its environment could call it. The first deployment showed that it works,
and also that nobody could use it. That record asks for a new one before anything outside may call the appliance, saying
who may call it and how they sign in.

## Decision

1. **Open to listed addresses only.** `appliance_allowed_ip_ranges` lists public IPv4 ranges. Azure Container Apps
   refuses every other address before the request reaches the program. The list is empty by default, which keeps the
   appliance internal. A range wider than /24 and a list longer than ten are refused, so it is not opened to
   everyone by mistake.
2. **Sign-in stays required** ([decision record 0004](0004-entra-token-validation-on-api-and-mcp.md)). The address list
   is a second lock, not a replacement. Only `GET /api/health` answers without a token; it shows the version, the limits
   and how many records there are, and no Azure data.
3. **Only named people can get a token.** The sign-in registration requires assignment, and
   `sign_in_user_object_ids` is who is assigned. An open appliance with nobody listed is refused at plan time, and so
   is one that uses a registration made by hand, because Terraform cannot see who that one lets in.
4. **People sign in with a client made for this**, "HCW Cloud Crawler client": a public client (a program on a person's
   own computer, so it has no password or certificate) that hands the browser's answer back to that computer only. It is
   the only application allowed to ask for access without a consent screen. It does not prove which program is calling:
   where the directory lets people consent, another program could ask a listed person.
5. **The Azure MCP container is never opened.** It has no setting for it.
6. **The way to use it is one command**, `scripts/cloud_crawler.py`. It keeps the sign-in encrypted for the person's own
   account on their computer. The appliance still stores no token.

## Alternatives considered

| Alternative | Benefits | Drawbacks | Reason not selected |
| --- | --- | --- | --- |
| Open to every address, with sign-in only | Works from anywhere, nothing to update | One lock instead of two on software marked not for production | The owner asked for one address |
| Let the Azure CLI ask for the token | No second registration | Any program using that person's Azure CLI sign-in could reach the appliance; the App's README says not to do it outside a sandbox | Wider than needed |
| A private network or VPN | No public address at all | A gateway that costs more than the appliance, and more to look after | Out of proportion for one person |
| A web page with its own sign-in | Friendliest to use | Has to be designed and built | Still possible later; the same address list and sign-in would apply |

## Consequences

- The appliance has a public name. Its safety now also rests on the address list and on Microsoft Entra.
- A home address changes now and then. The person is then refused (403) until the list is updated.
- Everyone behind the same public address passes the first lock; they still need to be listed people.
- No change in cost: opening the ingress adds no resource that is billed.
- `cleanup.ps1` removes the client registration with everything else.

## Validation

On 2026-12-26, against the development deployment: from the listed address `/api/health` answered 200 and a call to
`/mcp` without a token 401; from another address the answer was 403; the Azure MCP container did not answer from outside;
and the owner signed in with a browser and read the subscription (18 rows, no errors). The App's `VALIDATION.md` holds
the record. **Not verified:** a person who is not listed being refused a token.

## Rollback or revisit trigger

- **Close it again** by removing `appliance_allowed_ip_ranges` and applying. The client registration goes with it.
- **Reopen this record** when the appliance gets a web page, when it should be reachable from changing addresses, or when
  a service rather than a person has to call it.
