# Cloud Assessor App

The Cloud Assessor looks at an Azure estate and says, criterion by criterion,
where cost practice, resilience and Zero Trust fall short. Each finding comes
with the evidence behind it, and the report says honestly what it could not
see. This section is the long-form documentation for the **App**, the
repository
[saulpatinojr/HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App).

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the App repositories keep no wiki
    and no documentation folder of their own. Their long-form documentation
    lives on this site instead. The App repository keeps its Markdown to five root
    files (`README.md`, `CHANGELOG.md`, `REVIEW.md`, `TODO.md`,
    `REFACTOR_APP.md`), and its
    [`check-docs-governance.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/scripts/check-docs-governance.py)
    check holds it to that. The decision is in the
    [decision log](decision-log.md).

## Two editions, one engine

The Cloud Assessor comes in two editions. They share one assessment engine
and one web pane (the page a person looks at).

| | Appliance (the App) | Lab edition (the add-on) |
| --- | --- | --- |
| Repository | [HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App) | [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn) |
| Who runs it | Deployed into a client's own Azure subscription | Runs on the lab host behind [hybridcloudworks.com/tools/cloud-assessment](https://hybridcloudworks.com/tools/cloud-assessment) |
| How it sees Azure | Reads Azure Resource Graph (Azure's query service over every resource) and Cost Management live, under a managed identity (an Azure identity with no password to keep) | Never: a visitor uploads a Resource Graph export, and the image cannot even build an Azure credential |
| How often | Continuously, on a timer (every 60 minutes by default) | Once per upload |
| Where results live | In memory, replaced on every refresh | In memory, for at most 120 minutes |

The **engine** (`cloud-assessor-core`) is the part that reads resources,
checks them against the criteria catalog and scores the result. It is
written and released in the App repository. Each release attaches the engine
as a wheel (a ready-to-install Python package), and the lab edition installs
that exact file, pinned by its address and its checksum. Engine changes are
made in the App first and then adopted by the lab edition, never the other
way round.

The App's [README](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/README.md)
is the quick start, and its "Not production" notice still applies: the
results routes stay closed and the "not production" labels stay on until the
owner takes those steps on their own.

## The pages in this section

- [Assessment scope](assessment-scope.md): what the assessment measures,
  what it produces, who reads it and how often it runs.
- [Architecture overview](architecture-overview.md): the parts of the App,
  where the collectors stop and the engine starts, and how the two editions
  differ.
- [Azure access requirements](azure-access-requirements.md): the read-only
  roles and the managed identity the appliance needs, and what is still not
  provisioned.
- [Data handling](data-handling.md): how assessment data is classified,
  where it is kept and what is removed from logs and reports.
- [Development guide](development-guide.md): setting up a computer to work
  on the App and running its checks.
- [Decision log](decision-log.md): the owner's decisions, with dates, and
  the third-party integrations that were declined.

## Related pages on this site

- [Cloud assessment](../../architecture/app-to-addon/cloud-assessment.md)
  in the App-to-AddOn program: how the website frames the lab edition, its
  image pin on the lab host and the row in the site's tool catalogue. These
  pages do not repeat it.
- [App-to-AddOn program](../../architecture/app-to-addon/README.md): the plan
  that split each tool into an App and an add-on.
- [AddOn integration standard](../../standards/addon-integration-standard.md):
  the rules every add-on follows (health check, pane messages, limits).

## Where the work is tracked

- Backlog: the App's
  [TODO.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md).
- Questions only the owner can answer: the App's
  [REVIEW.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md).
- Finished work and releases: the App's
  [CHANGELOG.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/CHANGELOG.md)
  and its [releases page](https://github.com/saulpatinojr/HCW-CloudAssessor_App/releases).
- What reaches the lab edition from the App: the add-on's
  [whats-new-upstream.md](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/docs/whats-new-upstream.md).
