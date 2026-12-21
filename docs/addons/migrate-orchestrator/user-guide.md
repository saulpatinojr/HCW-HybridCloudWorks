# Migration Explorer: user guide

*Moved from `docs/demo/user-guide.md` in the AddOn repository on 2026-12-21. The AddOn keeps no documentation folder of its own; see the [section index](index.md).*

![The Migration Explorer pane after a run on the built-in sample: summary tiles, a notice that only an exported inventory was analysed and no Azure tenant was accessed, the "Download output bundle" and "Delete my data now" buttons, and the first rows of the resources table.](assets/migration-sample-result.png)

*What a run looks like, on the built-in synthetic sample (subscription `00000000-0000-0000-0000-000000000001`, every resource named `hcw-sample-*`), not a real inventory.*

1. Export **All resources → Export to CSV** from the Azure portal (include the Resource ID column for best results), or download the sample.
2. Drop the file. You see a preview and warnings about missing columns.
3. Answer only the questions that matter to you; skipped ones become labelled assumptions.
4. Run. Progress shows what the engine is doing (no hidden reasoning).
5. Read the summary and disclaimers, filter the table, click a row for the full decision record (evidence, confidence
   rationale, missing information, cross-tenant implications).
6. Download the bundle (`assessment-<first 8 characters of the id>.zip`) or delete your data immediately. Data expires automatically after 2 hours.

What the demo cannot tell you: anything that depends on configuration not in the export: SKU details, network topology,
private endpoints, encryption, identities, RBAC, data size, backup state. Those appear under *Missing information* and
*requires authenticated validation*, which is what the enterprise edition is for.
