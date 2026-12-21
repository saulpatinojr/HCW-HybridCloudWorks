# Architecture overview

*Moved from `docs/architecture/overview.md` in the App repository on 2026-12-20. The App keeps no documentation folder of its own; see the [section index](index.md).*

```
resources.csv ──► csv-ingestion ──┐                        Azure (enterprise only)
                                  │                              │
                 azure-discovery ◄┘ (DiscoveryProvider)          │ Resource Graph (read-only, REST client in azure-arm)
                        │
      intent (questionnaire) ──► agents/orchestrator
                                   │  evidence-engine (rules/*.json, snapshot checksum)
                                   │  dependency-graph (discovered parent/child, inferred edges)
                                   │  landing-zone (profile, prerequisites)
                                   ▼
                          classification-engine ──► ResourceDecisionRecord[] + waves + summary
                                   ▼
                          artifact-generator ──► reports / terraform / scripts / runbooks / validation / evidence / manifest
                                   ▼
                          safety agent (blocks CRITICAL findings)
                                   ▼
            apps/cli · apps/appliance-api   (the lab web front, apps/lab-api + apps/lab-web, is downstream)
```

- **One core, two editions.** The lab edition is the same engine with `edition: "lab"` (called `"demo"` up to release v0.4.3): no authenticated provider can be
  constructed, authorization is capped at *planning*, every conclusion is capped at medium confidence.
- **Decisions are data-driven.** Rules in `rules/azure` carry Microsoft Learn provenance; the engine never guesses.
- **Four dimensions, not one.** Infrastructure, configuration, identity and data get independent dispositions.
- **Evidence states everywhere.** `observed-from-csv`, `derived-from-resource-id`, `inferred-from-type`, `user-supplied`,
  `general-rule`, `observed-from-azure-api`, `missing`, `requires-authenticated-validation`.

See [the decision records](decisions/index.md) for the decisions behind this shape and [Agents](agents.md) for agent boundaries.
