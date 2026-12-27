# The output bundle

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/demo/output-bundle.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below is unchanged apart from its
    links; a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.

!!! note "The spreadsheet file is new"
    `findings.csv` and its button came with engine 0.4.0 (AddOn pull request
    [164](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/pull/164), December 2026). The tool on the website shows
    them once the lab host runs AddOn release `v0.4.0` or newer; until then a result has the other three files.

Every result carries four report files. They are held in memory with the result, for two hours at most, and are
never written to disk on the server. Each is fetched by name with the owner token (the random key the upload answer
shows once):

```text
GET /api/uploads/{id}/files/{name}        with the header  X-Owner-Token
```

There is no single archive to download: the lab has no zip route. The pane's three download buttons fetch `report.md`,
`report.json` and `findings.csv`, and the pane shows the text of `NOT-AN-AUDIT.md` under **What "not an audit" means**.

| File | Saved as | Content |
| --- | --- | --- |
| `report.md` | `cloud-crawler-report.md` | The report for reading: the decision's title, id, version and status; a table of the four verdict counts with score and coverage; the findings table (verdict, claim, resource, observed, expected, reason); the review proposals with their recommended actions; and a closing section, "What is listed", that says how many findings exist, how many are listed and how many were left out. Its last line says it is not an audit. |
| `report.json` | `cloud-crawler-report.json` | The same result for programs: `engine` (name and version of `cloud-crawler-core`), `decision` (the draft decision record), `result` (`evaluatedAt`, `summary`, `findings`, `contradictions`, `proposals`) and `lab` (`edition: "lab"`, `callsAzure: false`, the not-an-audit line and the `listing` counts). |
| `findings.csv` | `cloud-crawler-findings.csv` | The listed findings for a spreadsheet program such as Excel, one row each: `verdict`, `severity`, `rule`, `resource`, `observed`, `expected`, `reason` and `checked`. |
| `NOT-AN-AUDIT.md` | `NOT-AN-AUDIT.md` | What the verdicts do and do not mean. The text comes from the engine and is in every bundle. |

## What is listed, and what is counted

The summary counts cover every finding. The files list at most 1,000 findings, the ones that matter first:
`contradicted`, then `unknown`, then `supported`. `not-applicable` findings are counted, not listed. A review proposal
names at most 100 resources. An observed or expected value longer than 1,024 characters is replaced by a marker that
gives its length. The `listing` block (and "What is listed" in `report.md`) states the exact numbers, so nothing is
left out without saying so. A result whose files would be larger than 8 MB together is refused (`422
result_too_large`).

## Your own data, returned to you

The bundle carries your identifiers (resource ids, subscription ids, tag values, your decision's text) back to you. It
is returned only to the holder of the owner token.

`report.md` is meant to be opened elsewhere. So text that came from your files (a resource name, a tag value, a title)
has the characters that Markdown and HTML would act on written as entities, and a line break inside such text becomes
a space. `report.json` keeps the original text, quoted.

`findings.csv` is made to be opened in a spreadsheet, where a cell that starts with `=`, `+`, `-` or `@` would run as a
formula. Such text gets an apostrophe in front, so it stays text. That also holds for what follows a semicolon or a line
break inside a name, because a computer set to a language that separates lists with semicolons starts a new cell there.
The file begins with a mark that says its text is UTF-8, so that Excel shows accented letters correctly. If all the
columns land in one, import the file (in Excel: **Data**, then **From Text/CSV**) and choose the comma as the separator.
