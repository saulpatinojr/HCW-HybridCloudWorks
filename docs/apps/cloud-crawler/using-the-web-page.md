# Using the web page

Cloud Crawler has a web page of its own. You use it to read your Azure, write down what should stay true, and see what
no longer is. This guide goes through its five tabs: **Overview**, **What it found**, **Decisions**, **Reviews** and
**Settings**. You do not need to have used it before.

> **For version 0.4.0 or later.** The page in version 0.3.0 is smaller, with fewer tabs and three kinds of rule. If your
> page shows all five tabs, this guide is for it.
>
> The steps here were tried with made-up Azure data, not on a deployment
> ([Known limitations](known-limitations.md)). Nothing on the page can change anything in Azure.

## Words you will meet

| Word | What it means |
| --- | --- |
| Decision | Something your team agreed about its Azure, for example "production is reliable". It holds one or more rules. |
| Rule | One thing that can be checked, for example "no high-impact reliability recommendation is open". |
| Reading | What the app got from Azure at one moment. It counts for one day, unless your deployment says otherwise. |
| Inventory file | A list of your resources with their settings, which you make in Azure and add on the page. |
| Review | A question to a person: a rule is broken, what do we do about it? |

## Open the page

- **On your own computer:** follow [Quick start](quick-start.md), then open `http://127.0.0.1:8080/`. There is no
  sign-in there.
- **On a deployment:** get the address from [Deploy to Azure](deploy-to-azure.md), "Use it from your computer", open it
  and choose **Sign in with Microsoft**. Only people on that deployment's list can sign in, and only from an internet
  address on its list.

You should see the **Overview**, with the headline "No rules to check yet".

## Read Azure for the first time

1. On **Overview**, press **Read Azure now**. If the app reads more than one subscription, first choose which one in the
   box next to the button, or leave it on **Every subscription**.
2. Wait. It can take a minute or two for each subscription.

You should see "Azure was read, and every decision in use was checked." Below it is a row of numbers: rules broken,
reviews waiting, high-impact recommendations, services being retired, and resources. Press a number to see what is
behind it.

If a list did not come back, the page says which one, for example "The policy list did not come back". Rules that need
that list keep using an older reading while it still counts, or say **Not known**.

One reading collects your resource groups and what is in them, the open recommendations of Azure Advisor (Microsoft's
free advice service) in all five of its categories, the services Microsoft retires within two years, and the policies
that are assigned (Azure Policy is Azure's own rule book).

If the button is grey, the app is not connected to Azure or was not told which subscriptions to read. See
`CC_AZMCP_MODE` and `CC_WEB_SUBSCRIPTION_IDS` in [Configuration](configuration.md).

## Add a decision

### From a ready-made set

1. Open **Decisions**.
2. Press **Add a decision**.
3. Under **Start from**, choose a set:

    | Set | What its rules are about | Needs an inventory file |
    | --- | --- | --- |
    | Reliability | Open high- and medium-impact reliability recommendations, and services retiring within 180 days. | No |
    | Security | Open security recommendations, and data stores closed to the internet and encrypted. | For four of its six rules |
    | Cost | Savings that Azure Advisor found and nobody has taken. | No |
    | Order | One set of regions, an `owner` tag on everything, names that follow your pattern. | For the tag rule |
    | Retirements | A warning at one year and a more serious one at 90 days. | No |
    | Production platform | For what is tagged `env=prod`: private, zone redundant, under a managed identity, with an owner. | Yes, for all of them |

4. Read the rules and change what does not fit. In **Order** you have to type your own name pattern, such as `app-*`;
   the star stands for anything.
5. Press **Save and start checking**. This accepts the decision in your name.

You should see "Saved. Its rules were checked." and the decision with a word behind each rule: **Holds**, **Broken**,
**Not known** or **Nothing to check**. If nothing has been read yet, it says that the rules are checked when Azure is
read.

To let somebody else decide, press **Save as a draft** instead. A draft counts for nothing until a person accepts it.

### By hand

1. Open **Decisions** and press **Add a decision**.
2. Choose **Nothing**.
3. Give it a name. "Why" is optional, and helps whoever reads it next year.
4. If you want, name the resource groups it is about. Leave the box empty for all of them.
5. Under **Rules**, choose a rule and press **Add**.
6. Fill in its boxes. The buttons with a plus sign are suggestions from what was read.
7. Choose **How serious** it is. Serious rules count for more in the score.
8. To check only some resources, open **Limit it to some resources** and name types, names or tags. (Advisor rules can be
   limited to types only, and the policy rule not at all.)
9. Repeat steps 5 to 8 for each rule.
10. Press **Save and start checking** or **Save as a draft**.

### The rules on offer

| Rule on the page | Needs an inventory file |
| --- | --- |
| No open recommendation of a kind | No |
| Nothing depends on a service that is retiring | No |
| A policy stays assigned | No |
| Only in these regions | No |
| Only these kinds of resource, or never one | No |
| Names follow a pattern | No |
| A tag is always there | Yes |
| Only these sizes (SKUs) | Yes |
| Closed to the public internet | Yes |
| Reached over a private endpoint | Yes |
| Encrypted connections only | Yes |
| A recent TLS version (TLS is the encryption of a connection) | Yes |
| A managed identity instead of passwords | Yes |
| Encrypted with a key of your own | Yes |
| Spread over availability zones | Yes |

A rule that is limited by tags needs a file too, because Azure's own list does not give the tags.

**A policy stays assigned** offers only policies that are assigned to a subscription itself and that were already read.

Some rules can answer only for some kinds of resource. "Encrypted connections only", for example, knows storage
accounts and web apps. When you limit a rule to a type it cannot check, the page says so and lists the types it can check.

## Add an inventory file

When the app reads Azure it gets each resource's name, type and region, and nothing about its settings. A file fills
that in.

1. Open **What it found** and open **Add an inventory file**.
2. If the page asks which subscription the file is from, answer that first. The command in step 4 changes with it.
3. Open [Azure Cloud Shell](https://shell.azure.com) (a command window in your browser that is signed in to Azure) and
   choose **Bash**.
4. On the page, press **Copy** below the command.
5. Paste it into Cloud Shell and press Enter. If it asks to install `resource-graph`, answer `Y`. The command only
   reads. It looks like this, with your subscription's id in it:

    ```bash
    az graph query --subscriptions 00000000-0000-0000-0000-000000000001 --first 1000 --output json \
      -q "Resources | project id, name, type, location, resourceGroup, subscriptionId, tags, sku, zones, identity, kind, properties" > inventory.json
    download inventory.json
    ```

    Your browser should download `inventory.json`.

6. Back on the page, choose that file under **The file**.
7. Press **Add the file**.

You should see "Added inventory.json:" and the number of resources, and every decision in use is checked again. If you
have more than 1,000 resources, the page says that there are more in Azure than the file holds. What is missing stays
**Not known**.

Four things to know:

- **A file counts for a week.** A rule you add on the page for something only a file can answer starts at **A reading counts
  for**: **One week**, as long as the file is kept. After that it says **Not known** until you add a new file.
- **A file does not renew itself.** Add a new one after you changed settings in Azure. When a later reading shows that a
  resource was deleted, the rules stop counting it, but it stays in the list on this tab until the file runs out. When its
  whole resource group was deleted, the rules count it until then too.
- **Too large?** The page names the most it takes, normally 5 MB and 5,000 rows. Leave `properties` out of the command,
  or ask for one resource group at a time. Without `properties`, most security rules cannot be answered.
- **A Terraform state file, or a plan saved as JSON, works too.** (Terraform is a tool that creates cloud resources from
  files.) It says nothing about the three encryption rules (connections, TLS version, your own key), and it holds only
  what Terraform manages, so a rule can look fine while a resource made by hand breaks it. Read
  Azure as well: then what the file leaves out shows as **Not known**.

Values that look like passwords and keys are removed before the file is kept
([what that does not promise](known-limitations.md#what-redaction-does-not-promise)).

## Find something in what it found

1. Open **What it found**.
2. Press a kind, such as **Recommendations** or **Resources**.
3. Narrow the list with **Search** and the boxes next to it. A box appears only when there is something to choose from.
4. Press a line to open it. You see what to do, a link to Microsoft where there is one, and the resource's id.

To take the list with you, press **Download this list**. You get `cloud-crawler-list.csv`, a file for a spreadsheet,
with every line that matches your filters, including those not shown yet. An apostrophe in front of a `=`, `+`, `-` or `@`
is there on purpose: it keeps the spreadsheet from running a name as a formula. Since version 0.4.1 that also holds on
computers that separate lists with semicolons.

### Make a rule from something you found

1. Open a line on **What it found**.
2. Next to **Make it a rule**, press the rule it suggests. For a recommendation that is, for example, "No high-impact
   security recommendation is open"; for a resource, that everything stays in its region, or that there is no resource
   of its type.
3. The form for a new decision opens with that rule in it. Check it, and save it as above.

A line without **Make it a rule** has no rule that fits it.

## Look after your decisions

On **Decisions**, each decision has some of these buttons.

| Button | What it does |
| --- | --- |
| **Change** | Opens the form with everything filled in. |
| **Copy** | Starts a new decision with the same rules. The first one is not touched. |
| **Save to a file** | Downloads the decision. Keep it as a backup, or use it on another deployment. |
| **Take out of use** | Stops checking it and closes its open reviews. It moves to **Old decisions** at the bottom. |
| **Discard** | The same, for a draft. |

**Take out of use** and **Discard** ask first, and cannot be undone. You can still copy an old decision.

To open a decision from a file:

1. Press **Add a decision**.
2. Choose the file under **Or open a decision saved as a file**.
3. Check the form, then save it. When the file names only subscriptions this app does not read, the page puts in its own.

### Drafts, and what accepting replaces

A decision in use is never changed in place. When you press **Change** and save, a new decision is written.

- **Save and start checking** puts the new one in use at once, and the old one moves to **Old decisions**.
- **Save as a draft** leaves the old one in use. The draft says "Accepting it replaces" and the old one's name. The change
  takes effect when somebody presses **Accept and start checking** and then **Accept and replace**.

Replacing cannot be undone, and it closes the old decision's open reviews.

## Answer a review

When a rule is broken, a review appears on **Reviews**, under **Waiting**.

1. Read **What was found** and **What is suggested**.
2. Type a reason if you like. It is kept with your answer.
3. Press one of the two:
    - **Approve** means "we will do this". You are asked again if a later check still finds it.
    - **Decline** means "we accept it as it is". You are asked again only when something new breaks the rule: another
      resource, or the same one after it was fixed in between.

The review moves to **Answered**. Your answer changes nothing in Azure, and it does not change the verdict either: a
broken rule stays **Broken** until Azure or the decision changes.

If a new check changed the review while you were reading, your answer is refused with "This review changed after it was
shown". Read it again and answer again. Reviews under **Closed** closed by themselves, because their decision was
replaced or taken out of use.

## Get a report

1. Open **Decisions**.
2. On a decision that is in use and was checked, open **Download a report**.
3. Choose **To read (Markdown)**, **For a spreadsheet (CSV)** or **For a program (JSON)**.

The report holds the last check: every rule, every resource and what was seen. It is a check on your own decisions, not
an audit.

## Read the score

**Overview** shows two numbers for each decision in use.

- **Score** says how much of what could be checked matches your rules, out of 100. Serious rules count for more. It counts
  every resource checked, so a rule about many resources weighs more than one about a few.
- **Checked** says how many of the rules got an answer. A rule that is **Not known** lowers this number and never the
  score. So look at both: a score of 100 with 2 of 6 rules checked is not good news yet.

A dash instead of a score means that nothing could be answered, or that a reading has become too old.

From the second scored check on, **Score, check by check** draws past scores as a line. Move the pointer over it to see
one check, or open **Show as a table**. It shows up to the last 100 checks.

## When a rule says "Not known"

**Not known** means that the app has no answer, and says so instead of guessing. The line under the rule gives the
reason.

| What you see, or what is going on | What to do |
| --- | --- |
| "The last reading is too old to rely on." | Press **Read Azure now**. For a rule that needs a file, add a new file. |
| "Some or all of what it needs was not read." | Press **Read Azure now**. If a list did not come back, the page names it; try again later. |
| "Azure's list does not say." | Add an inventory file. |
| "3 could not be checked", with names | Open **Show it** or **Show all** to see why. Usually the file does not have that resource, or lacks the setting. |
| Every rule about a subscription has something that is not known | The app may read only some of its resource groups. Give its reader the whole subscription ([Deploy to Azure](deploy-to-azure.md)), or accept that **Checked** stays below full. |
| The decision covers a subscription that was not read | Read that subscription too, or change the decision. |

## Settings

**Settings** shows how the app is set up: which subscriptions it reads, whether it reads by itself, whether records
survive a restart, and the largest file it takes. Nothing can be changed there. The third column names the
[Terraform variable](deploy-to-azure.md) that sets it. Below that is the list of records it holds, and until when each
one counts.

**Look at "Records survive a restart" before you put work into decisions.** If it says **No**, a restart or an update
empties everything. Save each decision to a file, or have the records kept
([Configuration](configuration.md#keep-the-records-across-a-restart)).

See also [Troubleshooting](troubleshooting.md) and [Known limitations](known-limitations.md).
