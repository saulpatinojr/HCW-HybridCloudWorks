# Design details

An architecture design opens on one screen: its name, its diagram and four
panes. Each pane is a door to a longer part below. This page says what those
parts are, where their words live, and how to write them for another design.

The first one done is
[Secure 2-Tier Application on Azure](https://hybridcloudworks.com/azure/architecture-designs/secure-2-tier-azure).
Copy that one.

## The doors

| Pane | Opens | Link |
|---|---|---|
| How it works | The walk-through on the diagram, at step 1 | `#how-it-works` |
| Key services | A section for each service | `#services`, or `#service-key-vault` for one |
| Security and best practices | The Well-Architected assessment | `#security` |
| Outcome | The build steps and the Terraform, and the monthly cost | `#build` and `#cost` |

`#overview` opens the overview. A design that has none of a part has no door to
it: the pane leads to the overview instead.

## The files

For a design at `/azure/architecture-designs/secure-2-tier-azure`:

| File | What it holds |
|---|---|
| `frontend/src/data/architectures.js` | The first screen: title, promise, steps, services, practices, outcome, cost traps |
| `frontend/src/data/designDetails/azure/secure-2-tier-azure/details.js` | The four long parts |
| `frontend/src/data/designDetails/azure/secure-2-tier-azure/main.tf` | The Terraform a reader sees and downloads |
| `frontend/public/diagrams/icons/<provider>/` | The provider's own icons of the services |

A folder with a `details.js` in it is found by itself; there is no list to
update. The long parts load when somebody opens the design, so they cost other
pages nothing. A design edited in the admin portal keeps what was typed there,
which wins over these files.

## Rules

1. **Everything here is public and under the owner's name.** A score, a price or
   a "checked" needs something the reader can check, and the day it was read.
   Without one, leave it out.
2. **The assessment** goes through the provider's own checklist. Take each line
   a design can meet or miss, mark it `met`, `partly` or `open`, and say why in
   a sentence. Lines about how a team works are not scored; `checklistLength`
   says how many lines there are in all. For Azure a line is an entry of
   Microsoft's checklists; for AWS it is a question of the framework, such as
   SEC05; for Google Cloud, one of the framework's principles; for a FinOps
   design, a capability of the FinOps Framework. The page counts the scores itself. Do
   not write that a person reviewed them.
3. **The cost** is a list of lines: how many, of what, at what price. The page
   adds them up. Read each price from the provider's price list and set
   `checkedOn` to that day. Say what the numbers assume and what is left out.
4. **The Terraform** builds everything in the diagram and nothing else. The
   *Design Terraform* check runs `terraform fmt` and `terraform validate` on it.
   `terraformChecked` says that, and says that it has not been applied, until
   somebody has.
5. **A part that cannot be written honestly is left off.** Some designs have no
   monthly cost of their own, or no Terraform that would build them. Leave
   `costAnalysis` or `terraformCode` out and say why in `leftOut.cost` or
   `leftOut.terraform`; the page shows that sentence in its place.
6. **The services** are the ones on the first screen, in the same order and with
   the same names. Each says what it does in this design and how it is set, not
   what it can do in general.

## Adding one

1. Make the folder and copy `details.js` and `main.tf` from the design above.
   The words every design shares are in `frontend/src/lib/designDetails/authoring.js`.
   Name the new `details.js` in `.qlty/qlty.toml`, as `docs/security/scanner-triage.md`
   says, or the smell check takes its rows for copied code.
2. Write them for the new design, and correct the first screen in
   `architectures.js` where the two disagree. List every correction, with its
   source, in the pull request.
3. Put the total in `estimatedCost`, in the outcome, on the design's card on the
   gallery page, and in the budget in `main.tf`.
4. Run `npx vitest run src/data/designDetails` in `frontend`. It fails when a
   service has no section, a mark has no source, an icon is missing, or two
   places give a different cost.
5. List the scores in the pull request, for the owner to read before it merges.

## Where the code is

- `components/templates/ArchitectureDeepDiveTabs.jsx`: the long parts.
- `components/architecture/`: `DesignServices.jsx`, `ChecklistAssessment.jsx`
  and `MonthlyCost.jsx`.
- `components/templates/architectureModel.js`: `paneDoors` and `tabOfHash`,
  which say what leads where.
- `.github/workflows/design-terraform.yml`: the check on the Terraform.
- `e2e/design-diagram.spec.js`: checks in a real browser that a door opens its
  part and brings it into view.
