# User guide

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/demo/user-guide.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below is unchanged apart from its
    links and the picture at the top (from the repository's README); a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.

![The Cloud Crawler pane after a run on the built-in sample: a note that the result is not an audit; six summary tiles (6 contradicted, 19 supported, 3 unknown, 24 not applicable, score 67.4, coverage 89%); a table of the four claims of the starter decision with the detector, severity and verdict counts of each; and a line saying the sample file was read into 13 resources.](assets/cloud-crawler-sample-result.png)

*What a run looks like:* the built-in fictional sample checked against the starter decision, not a real estate.

Cloud Crawler compares two things you give it: **what is built** (your evidence) and **what you decided** (your
architecture decision). It tells you, resource by resource, where the two agree and where they have drifted apart.

It never asks for credentials and never connects to your cloud. Your files are processed in memory, the result is
returned only to your browser session, and everything expires after two hours or when you delete it. The answer is not
an audit.

## 1. Add your evidence

Evidence is a JSON file that describes your resources. Three kinds are read:

- **An Azure Resource Graph export** (Resource Graph is Azure's inventory of your resources): a JSON array of rows, or
  an object with a `data` array, which is what `az graph query` prints. The fields that are read from each row are
  `id`, `name`, `type`, `location`, `resourceGroup`, `subscriptionId`, `zones`, `sku`, `identity`, `tags` and
  `properties`. This line writes `resources.json` (bash):

  ```bash
  az graph query -q "resources | project id,name,type,location,resourceGroup,subscriptionId,zones,sku,identity,tags,properties" --first 1000 -o json > resources.json
  ```

  The same in PowerShell, which needs the last part so the file is saved as UTF-8 text:

  ```powershell
  az graph query -q "resources | project id,name,type,location,resourceGroup,subscriptionId,zones,sku,identity,tags,properties" --first 1000 -o json | Set-Content -Encoding utf8 resources.json
  ```

  One query returns at most 1,000 rows
  ([`az graph query`, `--first`](https://learn.microsoft.com/cli/azure/graph?view=azure-cli-latest)), so for a larger
  estate narrow the query, for example with `| where resourceGroup == 'the-group-name'`.
- **A Terraform state** (version 4).
- **A Terraform plan**, as the JSON that `terraform show -json` prints.

A Terraform file is read into the Azure resources it describes and checked like an export. A plan counts as what
Terraform *would* build, not as what exists. Anything the file cannot say (a tag only known after apply, a value
Terraform marks sensitive) stays `unknown`; it is never guessed. A state file can hold secrets in plain text: remove
them before you upload it.

Drop the files on the pane or choose them. Limits: up to 5 files in one check, 5 MB in all, 5,000 rows. To try the
tool without your own data, press **Use the sample export**; the sample describes a small fictional estate.

## 2. Choose your decision

A decision says what should be true, as a list of claims such as "data stores have no public access". Pick one from
the list:

- **Starter decision**: four general claims that fit any export. Edit it before you rely on it
  (**Download the starter decision** saves a copy).
- **Two sample decisions**: one claim about zone redundancy, and a six-claim production baseline.
- **My own decision file**: a JSON file with a `title` and 1 to 20 `claims`. How to write one, and the list of checks
  (detectors) a claim can name, is in [`samples/README.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/samples/README.md).

The lab records your decision as a draft. It never accepts or approves a decision for you.

## 3. Check for drift

Complete the human verification, then press **Check for drift**.

## 4. Read the result

Every claim is checked against every resource, and each check ends in one of four verdicts:

| Verdict | Meaning |
| --- | --- |
| `supported` | What is built matches the decision. |
| `contradicted` | What is built differs from the decision. |
| `unknown` | The files cannot say. |
| `not-applicable` | The resource is outside what the claim covers. |

The verdicts come from fixed checks in the engine, never from a language model. Two numbers summarise them:

- **Score**: the share of `supported` among the clear answers (`supported` plus `contradicted`), weighted by each
  claim's severity.
- **Coverage**: the share of clear answers among clear answers plus `unknown`.

**Unknown lowers coverage, never the score.** A high score with low coverage means the files could not answer much.

Below the summary: a table with the counts per claim, what was read from each evidence file, the findings (filter them
by verdict; `not-applicable` findings are counted, not listed), **review notes** drafted from the contradictions, and
your decision as a **draft decision record**. Nothing in the review notes is approved; approving is a person's act.

## 5. Take the report with you, then delete it

- **Download report (Markdown)** and **Download report (JSON)** save the report. What is in them:
  [`output-bundle.md`](output-bundle.md).
- **Download findings (spreadsheet, CSV)** saves the list of findings as a file that Excel and similar programs open.
- **Copy report** puts the Markdown report on the clipboard. Use it if a download does not start, which can happen
  inside an embedded pane; the report is also shown as text you can select.
- **Delete my result now** asks you to press it a second time, then removes the result at once. If you do nothing, it
  expires after two hours.

This is not an audit: see what that means under **What "not an audit" means** in the result, or in the file
`NOT-AN-AUDIT.md`.
