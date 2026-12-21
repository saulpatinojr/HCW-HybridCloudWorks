# Hybrid Cloud Works documentation

This site documents [Hybrid Cloud Works](about.md): the website at
[hybridcloudworks.com](https://hybridcloudworks.com), the lab tools it carries, and the four full applications those
tools come from. Every page comes from the `docs/` folder of the
[public repository](https://github.com/saulpatinojr/HCW-HybridCloudWorks), is reviewed through pull requests like the
code, and is published on every merge.

The site has two parts, one per tab at the top of the page.

## Hybrid Cloud Works

The platform itself: what it is, its add-ons, and the engineering record of how the website is built and run.

- [About Hybrid Cloud Works](about.md): the website, the add-ons and the Apps, and how they fit together.
- **Add-ons**: the four lab editions the website shows under `/tools/`. Each section opens with what its full App
  does, then keeps the lab edition's own user guide, threat model, runbook and decision records.
  - [Cloud Assessor add-on](addons/cloud-assessor/index.md), behind `/tools/cloud-assessment`
  - [Cloud Crawler add-on](addons/cloud-crawler/index.md), behind `/tools/cloud-crawler`
  - [MigrateOrchestrator add-on](addons/migrate-orchestrator/index.md), behind `/tools/migration`
  - [NetworkEyes add-on](addons/networkeyes/index.md), behind `/tools/network-assessment`
- **The engineering record**: [decisions](decisions/index.md), [runbooks](runbooks/deployment-runbook.md),
  [standards](standards/naming-convention.md), [security](security/scanner-triage.md),
  [architecture](architecture/how-it-is-built.md), the [content contracts](content/blog-machine.md), the
  repository's own [README](repo/readme.md), [CHANGELOG](repo/changelog.md) and [TODO](repo/todo.md), and the
  [history](history/architecture-plan.md) of the move to Azure.

## Apps

The four full applications. Their repositories keep no documentation folder of their own (owner decision
2026-12-20), so their long-form documentation lives here. Each section has a **Lab edition** page that leads back to
its add-on.

- [Cloud Assessor App](apps/cloud-assessor/index.md): the engine and the appliance edition that assesses a client's
  own Azure scope under a managed identity, against FinOps, Well-Architected cost and Zero Trust criteria.
- [Cloud Crawler App](apps/cloud-crawler/index.md): the engine and the appliance that checks written architecture
  decisions against what Azure reports, with Azure MCP Server as the source of what Azure says.
- [MigrateOrchestrator App](apps/migrate-orchestrator/index.md): the engine, rules, `amo` command-line tool and Azure
  appliance that work out how each resource can move, and the decision records it shares with its add-on.
- [NetworkEyes App](apps/networkeyes/index.md): the multi-user web app that discovers Azure and AWS networks,
  checks them against typed rules and writes the reports, published as signed container images.

## New here?

- **To use the site**, go to [hybridcloudworks.com](https://hybridcloudworks.com): platform hubs, the certification
  index, planning tools, the four assessment tools and hands-on labs.
- **To try a tool before installing anything**, open its add-on section above. Each one says what the lab edition
  does, what it cannot do, and its limits.
- **For a first look at how the website works**, read
  [How HybridCloudWorks is built](architecture/how-it-is-built.md): one diagram, every component, a map of the
  repository and how a change reaches the live site.
- **To learn from it**, start with the [Naming convention](standards/naming-convention.md) page, written for someone
  who has never seen this estate.
- **To contribute or report a problem**, the repository's [README](repo/readme.md) has a short start, and open work
  is on the [HCW Work Board](https://github.com/users/saulpatinojr/projects/6).

The repository keeps two concise records beside this site: [CHANGELOG.md](repo/changelog.md) for completed work, and
[TODO.md](repo/todo.md) for the accepted risks. Open work is tracked as
[GitHub issues](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues) on the
[HCW Work Board](https://github.com/users/saulpatinojr/projects/6).

## Engineering references

- [Architecture decision records](decisions/index.md)
- [Architecture review 2026-08](architecture/architecture-review-2026-08.md): the six-layer review of record, 62
  findings with evidence, failure mode and recommendation, plus the areas that came back sound
- [Deployment runbook](runbooks/deployment-runbook.md)
- [Admin sign-in rollback](runbooks/admin-signin-rollback.md): what to do when nobody can sign in to `/admin`, and how
  to tell a configuration problem from the other things that look like one
- [Alerting and support](runbooks/alerting-and-support.md)
- [Copilot code review MCP servers](runbooks/copilot-code-review-mcp.md)
- [MCP servers: OAuth Connect](runbooks/mcp-oauth-connect.md): signing the AI Engine in to Replicate's and
  Hostinger's hosted MCP servers, what each result means, and how the tokens are kept and renewed
- [Labs host access and Arc onboarding](runbooks/labs-host.md): reaching the lab host from a desktop over SSH and VS
  Code, onboarding it to Azure Arc, what Connected looks like, and how to disconnect
- [IaC repository standard](standards/iac-repository-standard.md)
- [Naming convention](standards/naming-convention.md)
- [Variables and secrets](standards/variables-and-secrets.md)
- [Resource validation report](architecture/resource-validation-report.md)
- [Cost analysis](architecture/cost-analysis.md)

## Start here if you are not the owner

Most of the Hybrid Cloud Works part of this site is an operating record for one estate. One page is written for a
reader who has never seen it and uses generic resource names throughout, so it is the best place to start:

- [Naming convention](standards/naming-convention.md): a complete CAF scheme for an Azure Landing Zone, including the
  constraints that override it

The [runbooks](runbooks/deployment-runbook.md) name this estate's real resources, because an operator cannot use them
otherwise. They are published for the same reason everything else here is (the reasoning is the point), but the
procedures are specific to one tenant, not a template.

The add-on and App sections are different: they describe products anyone can run, and their examples use fictional
samples only (subscription `00000000-0000-0000-0000-000000000001`, resources named `hcw-sample-*`).

## Historical records

The migration and cutover pages are retained as historical evidence for how the current Azure platform was built.
They are not active runbooks for starting a new migration. Current code, the root SOP documents, and the deployment
runbook take precedence when they differ.
