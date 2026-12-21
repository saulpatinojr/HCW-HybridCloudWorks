# Decision record template

Copy this page to start a new decision record for the Cloud Assessor AddOn.
Save it in this folder, `docs/addons/cloud-assessor/decisions/` in the
website repository, as `NNNN-short-title.md`, where `NNNN` is the next
number in the [decision log](../decision-log.md) (next number: **0004**).
Add it to the decision log and to the site menu in the same pull request. A
decision that replaces an earlier one sets the earlier record's status to
**Superseded by NNNN** rather than editing its content. A decision about the
engine or its criteria is the App's, not the AddOn's: it goes in the
[Cloud Assessor App decision log](../../../apps/cloud-assessor/decision-log.md).

The AddOn's first three records use a shorter layout (Status, Context,
Decision, Consequences); new ones follow this template, the same one the
Cloud Crawler App uses.

```markdown
# NNNN. Title

- **Status:** Proposed | Accepted | Rejected | Superseded by NNNN | Deprecated
- **Date:** YYYY-MM-DD
- **Owners:** names or teams accountable for the decision
- **Issue:** link to the decision issue

## Context

The problem, requirement, constraint or change that requires a decision.

## Decision

What was decided and the intended end state.

## Alternatives considered

| Alternative | Benefits | Drawbacks | Reason not selected |
| --- | --- | --- | --- |
| | | | |

## Consequences

Business, security, reliability, cost, performance, compliance, data and
operational effects, positive and negative.

## Validation

Implementation owner, acceptance criteria and the evidence that shows the
decision is in effect.

## Rollback or revisit trigger

How the decision can be reversed, or the evidence that would reopen it.
```
