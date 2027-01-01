# Working agreements

## Explanations are written for a junior administrator

Owner instruction 2026-10-21, a standing requirement for every session. The
person reading an explanation is a junior administrator: new to this estate,
without the history behind a decision, and possibly meeting the term for the
first time. An explanation that is correct but cannot be followed costs the same
round trip as a wrong one. This section is about how things are *explained*; the
next one is about how *commands* are written. Both apply at once.

- **Write the way you would talk a colleague through it at the next desk.**
  Plain, conversational sentences and short paragraphs. Say what happened and
  why it matters before the detail of how.
- **Assume no background.** Do not lean on earlier sessions, issue numbers or
  file names the reader has not met. Say in a few words what a thing is before
  relying on it: "the ruleset (the repository's merge rules)", not "the
  ruleset".
- **Avoid jargon. When a technical term cannot be avoided, explain it once,
  in a short clause, where it first appears.** "A junction (a folder that is
  really a shortcut to another folder)." Where two words are both accurate,
  use the plainer one.
- **When the owner has to act, give numbered steps.** One action per step, in
  the order they happen. Each step says what to do, gives the command from the
  next section or the exact URL, says what they should see when it worked, and
  says what to do if they see something else. A step that deletes, spends or
  cannot be undone is flagged *before* the step, not after.
- **Link the source.** Where official documentation explains the thing
  (Microsoft Learn, GitHub Docs, HashiCorp, the vendor's own page), link it,
  and link the repository's own `docs/` page, issue or PR for the history
  instead of retelling it. Use a link opened or found in search during the
  session, never one rebuilt from memory; when none can be found, say so
  rather than guess.
- **Keep the rigour; change the voice.** Plain language is not less
  information. Exact names, identifiers, command output and the line between
  "checked" and "not checked" all still go in, after the plain explanation or
  in a code block.
- **Where this applies:** everywhere in this repository. Replies, PR
  descriptions and issues, documentation, code comments, commit messages and
  replies on review threads all get the same plain wording. Length is not
  changed by this: a commit subject stays short and a code comment stays brief,
  but the words in them are ordinary ones, and a term that needs explaining is
  explained or linked.

## You run the work; the owner is the last gate, not the first

Owner instructions of 2026-10-25, repeated several times in one day, so they
are written down here instead of being asked for again. The owner is a
single person who does no GitHub administration and does not want round
trips. The session is the orchestrator of a team of agents and does the work.

- **Do every ticket you can, in order, without asking.** The owner is needed
  only for a decision that is truly theirs (money, a licence, what to say in
  their name, an outward message from them) or for an action only their own
  account can take. When a decision already has a recommendation and no one
  objects, record it on the ticket and act on it; do not ask the owner to
  "approve" something that is yours to decide.
- **A missing permission is never the reason to hand work back.** The owner
  can grant any permission. Say exactly which one is missing (the setting and
  its link), keep working on everything that does not need it, and carry on as
  soon as it is granted. The one thing you do not do is work around a refusal
  from the safety check; you ask the owner for an explicit "allow" and give
  the exact action.
- **Call out every discrepancy you notice, even when nobody asked.** Owner
  instruction 2026-10-31, given after a session pointed out that Cloud Crawler
  was the only add-on without `CORE_AUTOMERGE=true`. When one repository, file
  or setting differs from its siblings, from the documentation or from what a
  ticket says, name the difference in your message with its link, say whether
  it looks deliberate (and where that is written down) or like an oversight,
  and give the fix. Do not quietly fix it or quietly leave it.
- **A finding outside the task is put to the owner as a decision.** Owner
  instruction 2026-12-25, in the owner's words: "these are the kind of
  things I actually need you to steer me in correctly, when you find stuff
  like this, point out why it should be fixed and why not and request if a
  new session should be created, i will then decide." It was given after a
  session fixed two scripts and mentioned, in passing, that about thirty
  others had the same weakness and that the workflows calling them trusted
  a silent exit. So when work turns up something wider than the task (a
  weakness repeated across files, a follow-up a review suggests, a class of
  fault and not one case), the closing summary gives it a short block of
  its own: what it is, with its link; why it should be fixed; why it might
  not be (cost, risk, how little it can reach today); a recommendation; and
  the question whether a new session should be started for it. The owner
  decides. The session does not start that work on its own, and does not
  bury the finding in a sentence.
  Where the line falls (a session's reading, not the owner's words): a
  point that can be fixed inside the files the pull request already
  touches is fixed there, as "Do not open a new ticket for a small point a
  review finds" says. A point that needs other files, or that is one case
  of a fault repeated elsewhere, goes to the owner this way.
- **GitHub administration is yours.** Rulesets, board fields and views,
  labels, issue and pull request housekeeping, variables, closing and
  reopening, merging a pull request whose checks and reviews are in order: do
  them through `gh` and the GraphQL API. Test before you ever say something
  cannot be done through the API, and show the evidence for a real limit
  (known one: GitHub has no API to create or edit a project's built-in
  workflows. A script on the owner's computer used to add the App
  repositories' tickets to the work board instead. The owner decided on
  2026-12-31 that it is no longer needed, so App tickets are no longer added
  to the board automatically).
  A cloud session (Claude Code on the web, claude.ai/code) has five more
  limits, because its GitHub calls go through the Claude GitHub App (the
  app installed on the owner's GitHub account for web sessions) and a
  proxy (a go-between that checks each request before it reaches GitHub),
  rather than the owner's own `gh` sign-in. The first two were seen on
  2026-11-11
  ([#1683](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1683)),
  the third on 2026-11-22 on the App's
  [`Protect main` ruleset](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/rules/25778324),
  the fourth on 2026-11-23 while cutting the App's
  [v0.4.3 release](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/releases/tag/v0.4.3),
  and the fifth on 2026-11-25 while cleaning up a closed pull request's
  branch.
  - **GraphQL is refused.** GraphQL is GitHub's second API, which many `gh`
    commands use under the hood; `gh api graphql`, `gh pr view --json` and
    `gh pr list` were all refused with HTTP 403 (not allowed) "GitHub
    GraphQL is not available from Claude Code sessions". Use `gh api` with
    the REST API (GitHub's main API, the `repos/...` routes) instead. For
    jobs REST has no route for, the error names extra routes under
    `repos/{owner}/{repo}/pulls/{n}/ccr/`: `review_threads` (GET),
    `comments/{comment_id}/resolve` and `/unresolve` (POST, with a
    `comment_id` from the thread's entry in `review_threads`),
    `ready_for_review` and `convert_to_draft` (POST), and `auto_merge` (PUT
    or DELETE). These are served for cloud sessions, not by GitHub, so
    GitHub Docs does not describe them. Not yet tested from a cloud
    session: editing the work board, which is GraphQL only.
  - **Code scanning alerts cannot be read**; see "Code scanning's alerts
    are read on the pull request" below.
  - **Rulesets (a repository's merge rules) cannot be changed.** Reading
    a ruleset works, but changing one does not: on 2026-11-22 `gh api -X PUT
    repos/saulpatinojr/HCW-MigrateOrchestrator_App/rulesets/25778324` was
    refused with HTTP 403 "Write access to this GitHub API path is not
    permitted through this proxy", and the ruleset was left as it was. So
    a cloud session does not retry the call. It gives the owner the
    ruleset's link, the exact boxes and values to change, and the values to
    leave alone, then reads the ruleset back from the API to confirm the
    change once the owner says it is done.
  - **Tags cannot be pushed.** A tag is a permanent name on a commit; in
    the App and add-on repositories a `v*` tag starts the release and
    image workflows. On 2026-11-23 `git push origin v0.4.2` from a cloud
    session was refused with HTTP 403 by the proxy, and nothing reached
    GitHub. Everything before the tag still works from a cloud session:
    the version pull request, its merge, and the dry runs (`gh api -X
    POST repos/{owner}/{repo}/actions/workflows/{file}/dispatches -f
    ref=main` was accepted). So a cloud session does those, then gives
    the owner one guarded PowerShell line that fetches, refuses to tag
    unless `origin/main` is still the exact commit the dry runs passed
    on, and otherwise creates the annotated tag with the owner's GitHub
    no-reply address and pushes it. The guard matters: on 2026-11-23 the
    owner's `v0.4.2` tag landed on the dry-run commit after another pull
    request had changed `.github/workflows` on `main`, the release
    `check` job refused it, nothing was published, and since a pushed
    tag cannot be moved the release went out as `v0.4.3`.

  - **Branches cannot be deleted.** On 2026-11-25 `gh api -X DELETE
    repos/saulpatinojr/HCW-HybridCloudWorks/git/refs/heads/<branch>` was
    refused with HTTP 403 "Write access to this GitHub API path is not
    permitted through this proxy", and `git push origin --delete <branch>`
    was cut off ("the remote end hung up unexpectedly"); the branch stayed.
    So a cloud session gives the owner the **Delete branch** button at the
    bottom of the branch's closed or merged pull request, and checks
    afterwards with `gh api repos/{owner}/{repo}/branches/<branch>` (404
    means gone).

  Sessions on the owner's own computer use the owner's `gh` sign-in and
  have none of these five cloud-session limits.
- **A branch the `@claude` workflow made is the session's to finish.**
  Owner instruction 2026-12-01: "koda only opens tickets, you work and
  close them". Koda (the owner's agent) opens tickets, and may ask the
  `@claude` workflow (the automated job that works a ticket when a comment
  asks it to,
  [`claude.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/claude.yml))
  to work one. That leaves a branch named `claude/issue-<number>-…` with
  one commit and no pull request. A session takes it from there: brings it
  up to date with `main`, has a specialist agent review it as a stranger's
  change, opens the pull request, works the review, merges on the merge
  signal and closes the ticket. The line in such a request that says
  someone else will open the pull request is history, not an instruction.
  Such a branch may still type its entry into `CHANGELOG.md`, which the
  policy check now refuses; the session moves the entry into a file of its
  own while it brings the branch up to date ("A changelog entry is a file
  of its own", at the end). Branches that change the same code are still
  grouped into one pull request per area or taken one at a time.
- **Use the team.** Hand each ticket, review, build and test run to the
  matching agent (see "Use the specialist agents"), brief it fully, run
  independent ones in parallel, and check what comes back yourself before you
  call it done. Agents work in their own worktrees (separate working folders
  of the same clone), and those worktrees share one `git stash` list: on
  2026-10-31 two agents stashed and popped within seconds of each other and
  each got the other's changes. So an agent never uses `git stash`; to set
  work aside it makes a temporary commit on its own branch. The session's
  scratchpad folder is shared the same way (that day one agent's pull request
  body overwrote another's `body.md`), so every file an agent writes there
  carries a name unique to its task. Every briefing says both. Every
  briefing also says the next two things. They are lessons from 2026-12-01
  that a session proposed, not owner instructions, so the owner may change
  them. First, an agent that starts a preview or test server stops it
  before it finishes, matched by its command line, and says so in its
  report. That day two leftover `vite preview` processes each held one
  file of the website's installed packages open; a reinstall deleted part
  of the folder, hit the file and stopped, leaving the packages incomplete
  until both processes were found and stopped. Second, a step that
  resolves a merge conflict checks that no line starting with a conflict
  marker (the `<<<<<<<`, `=======` and `>>>>>>>` lines git writes into a
  file where two changes collide) is left before it commits, and the
  commands after a check are chained (joined with `&&`, so each runs only
  if the one before it succeeded) so that a failed check stops them. That
  day a session committed `CHANGELOG.md` to a pull request's branch with
  its three marker lines still in it, because the commands after its own
  failed check ran anyway. Nothing merged; it was repaired on the branch.
  Other Claude sessions work the App repositories: message them before
  touching the same files, never duplicate their branch, and never ask one
  to do something your own permissions refused.
- **The board is the list of work.** Every open issue of the site and the four
  add-on repositories is on the
  [HCW Work Board](https://github.com/users/saulpatinojr/projects/6) (the
  Ambassador outreach items stay on the private Ambassador board). The four
  App repositories' tickets are no longer added to it automatically (owner
  decision 2026-12-31), so a newer one may be missing: read those
  repositories' own issue lists as well. Work the board from
  the top: P1 now, then P2 next, then P3 later; "Gated" items wait only for the
  named gate. Close a ticket when its acceptance lines are met and say how you
  checked, linking the evidence.
- **The open-issue count is the measure, and a session lowers it.** Owner
  instruction 2026-12-04. A session asked to work the backlog opened with 33
  open issues and, days later, left 37: it spent its time on pull requests,
  scheduled-job output and reviews, and opened follow-up tickets for what the
  reviews found, while other sessions added more. The owner's ask was fewer
  issues. So:
  - **Close tickets before anything else** when the owner asks for the
    backlog to come down. Pull requests, Dependabot alerts and scheduled-job
    output are worked too, but they do not count as progress on that ask.
  - **Do not open a new ticket for a small point a review finds.** Fix it in
    the same pull request, or add it as a line to a ticket that is already
    open for that area. Open a new ticket only for a real defect or data risk
    that cannot be fixed in the work at hand, and say in the closing summary
    why it could not wait.
  - **Report the count.** Say how many issues were open when the work
    started, how many the session closed, how many it opened, and how many
    are open now, across every repository named in the bullet above (the
    site, the four add-ons and the four App repositories), with each ticket
    linked. Count other sessions' tickets too, so the number the owner sees
    is the real one. A repository the session cannot read is named as not
    counted, never left out quietly.
  - **A ticket whose remaining lines are only the owner's decisions** is not
    left open to hold them: ask the owner the question in one line with a
    recommendation, record the answer on the ticket, and close it.
- **Anything that recurs runs on a schedule, and its output is finished by
  one.** Owner instruction 2026-11-25. A weekly or monthly task is never
  left for someone to remember: it is a scheduled GitHub Actions job, and
  what those jobs leave behind (a failed run, a pull request with hand
  edits, an issue they open) is picked up by the daily scheduled session
  "Daily: finish what the scheduled jobs left" (09:13 UTC; listed in the
  owner's scheduled tasks at claude.ai/code), which fixes, finishes and
  merges it under the rules in this file and reports to the owner. A
  session that adds a scheduled job whose output needs a person or a
  session makes sure that daily session's instructions cover it, and never
  sets a one-off reminder for something that will come back.
- **Names follow the owner's convention.** Docker images are
  `img-<mo|ca|ne|cc>-<lab-addon|appliance-app>`, Docker OIDC connections
  `cnt-<name>`, Docker rulesets `rule-<code>-<role>`, and repositories use
  their official names (MigrateOrchestrator, NetworkEyes, CloudAssessor,
  CloudCrawler). Never "migration" or "network" as a repository name.
- **The closing summary is checked by a hook.** A Stop hook (a small program
  that runs when a session is about to end its reply,
  [`scripts/check-links-hook.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/check-links-hook.mjs))
  sends the reply back once when an item in a next-steps or waiting-on-you list
  has no link. The link goes on the same line as the item. It lives in the
  repository, not on the owner's computer (owner's wish, 2027-01-01). A cloud
  session does not always read `.claude/settings.json`, which starts it, so
  check the links yourself as well.

## One author, and no shared credit

Owner instruction 2026-12-28, in the owner's words: "on this entire site,
nothing is co-authored, co-engineered or co-anything - I am the sole author,
creator and owner." And the same day, after a credit line for Claude had
reached `main` with
[#2457](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2457): "we
need to make sure it stays clean moving forward". This replaces any default a
tool brings with it, Claude Code's own included. It covers the site, commits,
pull requests, issues, comments and releases.

- **Commit under the owner's name.** A cloud session starts with git set to
  "Claude", and that alone puts a credit on `main`: when GitHub squashes a pull
  request (turns it into one commit), it adds a "Co-authored-by" line for every
  person who wrote one of its commits and did not open it. So run these two
  lines (bash or PowerShell) in every new clone and worktree, before the first
  commit:

  ```bash
  git config user.name "saulpatinojr"
  git config user.email "34853639+saulpatinojr@users.noreply.github.com"
  ```

- **Write no credit line anywhere.** No `Co-authored-by`, no "Generated with"
  or "Generated by" a tool, no `Claude-Session` line and no link to a session,
  in a commit message, a pull request, an issue or a comment.
  `.claude/settings.json` switches off the ones Claude Code adds, but a cloud
  session does not always read that file, so this line is what holds there.
  One line a cloud session cannot keep out: its connection to GitHub puts
  "Generated by Claude Code" under every pull request description it saves,
  and puts it back when the session edits it out (seen on
  [#2460](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2460)). It
  stays on the pull request's page and never reaches `main`, so the check only
  notes it. The owner can delete it with **Edit**.
- **The owner's account opens the pull request.** GitHub makes whoever opens
  it the author of the merged commit, and that cannot be changed later. So a
  pull request that `claude[bot]` or Copilot opened is closed, and a new one is
  opened from the same branch.
- **Give every merge a message of its own.** With no message GitHub writes
  one, and that is when it adds its lines. With one it uses yours alone:
  [#2455](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2455) had
  commits by "Claude" in it, was merged with a message, and landed clean. This
  matters most for Dependabot's pull requests and the site app's, which are
  allowed to carry their own names. In bash, with the number and the two texts
  filled in:
  `gh api -X PUT repos/saulpatinojr/HCW-HybridCloudWorks/pulls/$PR/merge -f merge_method=squash -f commit_title="$TITLE (#$PR)" -f commit_message="$MESSAGE"`
- **Check before you push:** `node scripts/check-sole-author.mjs`. The same
  check is the last step of the required check "Validate root and documentation
  policy" ([`repository-policy.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/repository-policy.yml)),
  so a pull request with a credit cannot be merged. It says what it found and
  how to fix it. Do not add a name to its list of automation, or loosen it, on
  your own; that is the owner's decision.
- **Leave the old commits alone.** Commits from before this rule carry such
  lines. The owner was told that taking them out means rewriting the history of
  `main`, and answered on 2026-12-28 that they stay.

## Lines a session does not cross

Standing owner rules from earlier sessions. Until 2026-10-31 they were
scattered across those sessions' private notes and the root `MEMORY.md` handoff
file, and none of them was in this file, which is the one every session reads
first; they are collected here since
[#1455](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1455). The
section above says the session does the work; this one says the few things it
never does on its own.

- **Never print a secret, and never ask for one.** A secret is any password,
  token, key, client secret or connection string. Do not show its value in the
  terminal, a log, a commit, a pull request, an issue or chat, and do not ask
  the owner to paste one into chat; tell them which secure field to enter it
  in (a Key Vault secret, a GitHub secret's settings page) and let them do it.
- **Never put a real tenant, subscription or application id in a public file.**
  These are the long identifiers (GUIDs) that name the owner's Microsoft Entra
  directory, Azure subscriptions and app registrations. This repository is
  public, so a real one in any file, test or example is published. Use the
  placeholder `00000000-0000-0000-0000-000000000001` and the like instead. The
  redaction check
  ([`scripts/docs/check_redaction.py`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/docs/check_redaction.py))
  catches some of these in the docs and `MEMORY.md`, but not every file, so the
  rule is the session's to keep.
- **A tag that publishes an image cannot be taken back.** In a repository that
  publishes a Docker image (the four add-ons, for example), pushing a version
  tag such as `v0.1.1` starts the workflow that
  builds the Docker image and publishes it to the registry, where others can
  pull it at once. Push one only when both are true: the owner has said yes to
  that version, and a dry run (a run that builds and checks everything but
  publishes nothing) is green on the exact commit the tag will point to. In
  most add-ons that dry run is a manual run of `publish-images.yml`; its header
  comment says so, as
  [Cloud Assessor's does](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/.github/workflows/publish-images.yml).
  Where the header does not say a manual run publishes nothing, do not assume
  it; ask before tagging.
- **No admin bypass and no force-push to `main`.** An admin bypass is merging
  past the repository's rules with the owner's administrator rights (for
  example `gh pr merge --admin`). A force-push rewrites history that others
  have already pulled. Every change reaches `main` through a pull request that
  meets the rules in "Pull requests open ready for review" below.
- **Never run `terraform apply` or delete an Azure resource unless the owner
  has asked for that exact change.** That includes `terraform destroy`,
  confirming a run in HCP Terraform (its confirm button is an apply), an
  `az ... delete` and a delete in the Azure portal. A plan, `terraform
  validate` and the read-only `az ... show` and `list` commands are fine.
- **Rules already written elsewhere in this file, listed here so this section
  is complete:** a refusal from the safety check is never worked around ("A
  missing permission is never the reason to hand work back", above); sessions
  merge the pull requests they open and never hand the owner a merge, and
  since the owner's decision of 2026-12-12 they also take Dependabot's pull
  requests off draft and merge them, version bumps and security updates
  alike, once their required checks are green, and work pull requests and
  issues that security scanners open the same way ("A Copilot
  review that recommends approval" and "The ruleset requires no approval, but
  a review that asks for changes still blocks", below); and two
  pull requests that touch the same lines go one at a
  time ("Several PRs at once, but conflicts are resolved one at a time", at the
  end); and a session starts the server deploy only on the owner's word for
  that run and never approves it ("A website change must work against the
  server that is live today", below). The merge signal itself is the first
  bullet of "Pull requests open ready for review" below.

## A new credential arrives with its register row, its test and its reminder

Owner instructions 2026-11-22. A session set up the `@claude` workflow
([#1727](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1727))
with a new one-year token and added none of the parts the admin portal
already has for keeping track of one. The token worked, but nothing in the
portal knew it existed or when it would run out; the owner noticed, not the
session. The first fix
([#1760](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1760))
then covered the register and the reminder and still missed the Keys tab and
the Services tab, and the owner had to point at those too. So this is a
checklist to go down every time, not a principle to remember.

**When it applies.** A credential is anything that signs something in: a
token, an API key, a password, a client secret, a private key or a
certificate. Go down the checklist whenever a change **adds** one, **changes**
one (a new value, a new name, a new place it is stored, a new thing that
reads it, a new expiry), or **removes** one, and whenever a change adds,
changes or removes an API or outside service the site or a workflow calls.
In an add-on or App repository the workflow change is made there, and the
checklist is a pull request in this repository opened alongside it.

**How it is recorded.** The pull request description carries the checklist as
a table: one row per place below, saying *done* (with the file), *already
correct* (checked, nothing to change) or *does not apply* (with the reason in
one sentence). A place left off the table has not been checked. If it is not
clear whether a place applies, say so and ask the owner; do not leave it out
quietly.

**The places, in the order the owner meets them in the portal**
([Admin → Integrations](https://hybridcloudworks.com/admin/integrations)):

1. **Keys tab: where the value is stored and replaced.**
   [Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys)
   is where the owner pastes a new value in one step. It lists what
   [`secret-catalog.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/secret-catalog.js)
   declares, and a test holds that list to the Key Vault references in
   `infra/`, so a new row there is a Terraform change too. The owner expects
   to be able to rotate a credential here. If a credential cannot be put on
   this tab (for example it lives in GitHub, which the site cannot write to),
   say that in the table **and give the owner the shortest other way to
   rotate it**, as one command or one page; never leave the owner with a list
   of manual steps and no explanation.
2. **Services tab: the card that explains and tests it.**
   [Integrations → Services](https://hybridcloudworks.com/admin/integrations?tab=services)
   draws one card per service from
   [`serviceRegistry.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/integrations/serviceRegistry.jsx).
   A card says what the service is, what it does here, which pages use it,
   which way data flows and what the key can reach, and it has a **Test**
   button. **Add to the vendor's existing card before making a new one:** a
   second credential from a vendor that already has a card goes in that card
   as its own titled box (`keyGroups`), with its own description and its own
   test, so everything from one vendor is in one place (the
   [Gen AI group](https://hybridcloudworks.com/admin/integrations?tab=services&group=gen-ai)
   holds the Anthropic card, for example). A test that needs the stored value
   runs on the server, in
   [`connection-probe.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/integrations/connection-probe.js),
   so the value never reaches a browser. Where no test is possible, the card
   says why (`untestedReason`).
3. **Overview tab.**
   [Integrations → Overview](https://hybridcloudworks.com/admin/integrations)
   is built from the same registry, so a correct card appears there by
   itself. Check that it does and that its light means what the card says.
4. **Directory tab.**
   [Integrations → Directory](https://hybridcloudworks.com/admin/integrations?tab=directory)
   explains each service to a reader, from
   [`integrationsDirectory.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/integrationsDirectory.js)
   merged with the registry. Update the vendor's existing entry (what it
   powers, its documentation link) before adding a new one.
5. **Credentials tab: the register row.**
   [Integrations → Credentials](https://hybridcloudworks.com/admin/integrations?tab=credentials)
   shows the one list of every credential the estate uses, by name only and
   never by value:
   [`register.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/credentials/register.js).
   A row says where the credential is stored, what uses it, who issues it,
   whether anything renews it and how long it lasts. A credential used in
   more than one repository under one name is one row that names them all.
6. **The reminder.** A register row with `renewal: "hand"` (only the owner
   can renew it) and a `lifetimeDays` number gets a line on the reminders
   sheet by itself. Use the issuer's real expiry where there is one, and link
   the page that states it in the comment beside the number; where the
   issuer sets none, use `HAND_ROTATION_DAYS`. Do not open an issue with a
   date in place of this: an issue does not remind anyone.
7. **The Health page.** The [Health page](https://hybridcloudworks.com/admin/health)
   probes every service that has a Test with the same function, so a card
   with a test is covered. Check that the new probe shows there.
8. **The two standards pages.**
   [`required-inputs.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/required-inputs.md)
   (what must be set, and whether it is) and
   [`variables-and-secrets.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/variables-and-secrets.md)
   (why a stored secret is justified here and not a keyless sign-in).
9. **The Cost page: what it costs, and the subscriptions ledger.** Every
   card has a **Cost** line saying the kind of bill in plain words: per call,
   a plan, a free allowance, or nothing (a test fails a card without one).
   Never write an amount the owner pays or guess a plan: those are the
   owner's, and they are kept on the ledger at
   [Cost → Services](https://hybridcloudworks.com/admin/cost?tab=services),
   a sheet the owner fills in by hand
   ([`cost/services.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cost/services.js)).
   For a paid subscription, set `costOnLedger: true` on the card so it links
   the ledger, and check the vendor is among the ledger's suggestions
   (`SUGGESTED_VENDORS`): one with a Key Vault key is suggested by itself,
   and one without (a subscription only GitHub or the owner uses) is added to
   `SUGGESTED_SUBSCRIPTIONS`. Then tell the owner to add the row.
10. **The owner's own step, in the closing summary.** Say what only the owner
    can do: paste the value in the secure field, record the date it was made
    on the Credentials tab, and add the plan and price to the Cost page's
    ledger, because a session can neither read a secret nor know what the
    owner pays.

**Changing one** means going down the same list and correcting each place it
appears: a renamed secret is renamed in the catalogue, the card, the register
and both standards pages in one pull request; a new expiry changes
`lifetimeDays`.

**Removing one** means taking it out of every place above in the same pull
request, and telling the owner to revoke the old value at the issuer (with
the link), because deleting our copy does not switch the credential off. The
register's reminder row goes away by itself once the row is gone.

**Where the value is stored is a decision, and it is written in the register
row.** A value the *site's own code* reads goes in Key Vault through the Keys
tab. A value only a workflow reads is a GitHub Actions secret; putting a copy
in Key Vault that nothing reads makes an orphan, so that is done only when
the site is also given a use for it (a test, or passing it on), and the pull
request says which.

**Not every place fits every key, and that is said, not hidden.** Owner
instruction 2026-11-22. Some keys can be tested and cost nothing; some cost
money and cannot be tested; some have neither. For each key, the card says
which of these it has, in plain words: how it is **tested** (or that it
cannot be, and what to do instead), what it **costs** (a bill per call, a
subscription's limits, or nothing), how it is **replaced**, and when it
**expires**. A line that does not apply says so; it is not left out.

**Never add exposure to make a tab work.** A key that only GitHub reads stays
only in GitHub. Do not copy it into Key Vault, and do not give the site a way
to write GitHub's secrets, just so the Keys tab or a Test button has
something to do. List it instead: its box on the vendor's card says where it
is stored, gives the one line that replaces it, and links where to check it
(the Claude Code box on the Anthropic card is the example,
[`ClaudeCodeNote.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/integrations/ClaudeCodeNote.jsx)).
Giving the site a new power over another system is the owner's decision,
asked for on its own, never a side effect of adding a key.

The same habit applies beyond credentials. Before calling a feature done, ask
what the admin portal already has for that kind of thing (a register, a
health probe, a reminder, a settings page, a directory entry) and add the new
thing to each, in the same pull request.

## How the admin Pages connect

Owner instructions of 2026-11-25
([#1886](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1886)).
The admin portal (everything under `/admin`) is one connected system, not a
set of separate tools. A feature is not finished until it is joined up the
way this section describes.

**Words used here, the owner's own.** A **Blade** is a group in the sidebar
(Pipeline, Enhanced, Creative, Amplify, Spotlight, AI, Platform). A **Page** is
an entry under a Blade (Drafts, Speaking, Ambassador, Health). A **Tab** is a
section inside a Page (Ambassador's Programs, Evidence, Settings). Every Page
is one row of the nav registry,
[`frontend/src/config/adminNav.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.js),
which holds its label, route, icon, description and lowest role. The nav
stays in code; the owner does not want it editable from the portal.

**How the menu draws them** (#1951, redrawn in #2457). The shell
(`AdminLayout.jsx` and `components/admin/shell/`) has a side bar with every
Blade, a row at the top of the page with the open Blade's Pages, and the open
Page's Tabs under its title. On a phone the side bar is a row at the foot of
the screen, with a **Menu** drawer. The menu's content is the nav registry; a
Page's Tabs come from its own `tabs.js` (exports `TABS` and `resolveTab`),
given to `HubTabs`, and nothing else has to list them. Colours, spacing and
the three-word limit on Blade, Page and Tab labels are in the
[admin design system](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/admin-design-system.md).

**The four ways Pages connect.** The owner asked for all four:

1. **Hand-offs that remember where they came from.** A Page sends work to
   the Page that does that kind of work, instead of doing it itself. The
   receiving Page shows where the work came from, with a link back; the
   sending Page shows how far it has got.
2. **Related items.** A Page shows what other Pages hold about the same
   thing.
3. **The next step.** After an action, a Page offers the natural next Page.
4. **One "waiting on you" list.** Anything a Page needs from the owner
   reaches the Dashboard and Telegram, each item linking to the exact record.

**Rules.**

- **One engine per kind of work; other Pages hand work to it.** Content is
  drafted, reviewed, scheduled and published only by the Pipeline (Drafts →
  Review Queue → Editor → Publish → Live Pages). A Page that needs a piece
  of content (a contribution for a program, a talk's recap)
  starts a draft there and lists it; it never grows its own draft, queue,
  schedule or publish step. The same goes for the shared services below: a
  Page plugs into them and does not copy them.
- **Where a piece came from is one checked field, written once.** Content a
  Page sent carries `originRef` (`{ page, id, part, label }`): `page` is the
  sending Page's nav id, `id` the record on it. The server checks it against
  that record when the draft is created
  ([`page-links/origin-ref.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/page-links/origin-ref.js)),
  and no later save can change it (`originRef` is a protected field in
  `content-update-validation.js`, which also refuses any field name with a
  dot, because a partial update reads `originRef.label` as a path into the
  field). The caller never supplies the label; the server reads it from the
  record. The label kept on the piece is only the record's name when the
  piece was sent: every answer names the record as it is called today
  (`functions/src/lib/page-links/live-labels.js`, one read for each sending
  Page, only the fields in that Page's `labelFields`, nothing written, and
  never for a Page hidden from the caller), and shows the kept name when the
  record is gone, has no name, or cannot be read in time. Do not add another `source`-style field
  to say "this came from Page X".
- **A Page's name, icon and route come from the nav registry, never
  retyped.** Code that names or links another Page reads `navItemById(id)`
  and the deep-link helpers in
  [`frontend/src/lib/itemLinks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/lib/itemLinks.js)
  and
  [`frontend/src/lib/pageLinks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/lib/pageLinks.js).
  A Page that opens one record from a link reads a named parameter from
  `LINK_PARAMS` (`?program=`, `?application=`, `?evidence=` for one
  evidence row on Ambassador's Evidence tab, `?service=` for one
  service's card on Integrations → Services, and `?document=` for one
  document in the Doc Vault), so every link to it works the same way. A
  record's name is drawn as a link with `RecordLink` when
  the record is on the same Page (a real address whose ordinary click moves
  within the Page) and with `AdminLink` when it is on another Page; both are
  in `frontend/src/components/admin/shared/`.
- **Show the link where the content already shows its labels.** The "sent
  from" chip (`OriginChip`) lives inside `TaxonomyChips`, which every
  Pipeline list and board already renders, so a new Page's pieces are
  labelled everywhere with no change to any Pipeline page. Put a cross-Page
  label in a shared component like this, not in each page.
- **The state belongs to the record that owns it.** A sending Page reads a
  piece's stage from the content record each time (`GET
  cms/content?originPage=&originId=`); it never stores a copy of the stage.
  Two Pages then cannot disagree.
- **A record is kept once; another Page links to it and reads it live.**
  Owner decision 2026-12-25, after asking how large CRM products join their
  pages. A Page that uses another Page's record (an evidence row filed from
  a certification, a talk or a live piece) stores a link to it, the record's
  Page and id, and the things that are its own (for evidence: the programs,
  the requirement, verification, notes, reach, its own files). The record's
  facts (title, date, link, technology, exam code) and the record's own
  links and Doc Vault documents are read from the record each time and are
  never copied: a copy drifts the day the record is corrected. On the
  linking Page those boxes are read-only and say where to change them. A
  dated snapshot of what the record said when it was linked may be kept as
  the audit record, and is never used as the current value. The server does
  the read (`functions/src/lib/ambassador/live-source.js`, one read per
  source, nothing written; an agent key without the owning Page's switch
  gets no live read), and the browser reads the answer's `source` block
  (`frontend/src/components/admin/ambassador/linkedRecord.js`), behaving as
  before when a server sends none. A new hand-off that would copy a
  record's fields does this instead. A certification's prerequisites follow
  the same rule (2026-12-26): a certification keeps only the ids of the
  certifications that come before it (`cert-prerequisites.js`), one way, and
  the editor and the public Certifications page read each one's name, issuer and date
  from that certification itself. The published list names only
  prerequisites that are themselves displayed.
- **Prefer a list (a registry) over a new `if`.** The shared services below
  each have a list that a new Page joins with one entry. If a feature needs
  a third Page-specific branch in shared code, turn the branches into a list
  first. Each list on the server that the browser mirrors has a test that
  fails when the two differ (`pageLinks.test.js`, `itemLinks.test.js`;
  and for a rule, not a list: a live piece's address is worked out by
  `functions/src/lib/cms/piece-address.js`, the browser's copy is
  `getLiveUrl` in `frontend/src/lib/livePages.js`, and
  `pieceAddressMirror.test.js` runs both over every combination of the
  fields, so change the server file first);
  keep that pattern.
- **Join only where it helps the owner.** A link, chip or reminder is added
  because it saves the owner a step or a search, not to make Pages look
  connected.
- **A hand-off cannot happen twice by accident.** A button that creates
  something is disabled while its request is in flight. A step that may be
  repeated uses an id that is the same every time (Ambassador evidence from a
  piece of content is one row per piece, `importedEvidenceId`), so a second
  try finds the first result. A timer or reminder stamps what it has done
  under a conditional write (`ifMatch`), as the reminders sheet does.
- **Roles do not change across a hand-off.** Starting a draft for another
  Page needs only the editor role, the same as Drafts. Publishing still needs
  publisher, scheduling still needs publisher, and an agent key still
  cannot publish, schedule or delete. A hand-off never lets a lower role do
  what the target Page would refuse it. Nor does it let an agent key see more
  than its switches allow: a reference names a record and returns its name,
  so each Page in `ORIGIN_PAGES` names the switch that guards it
  (`agentSection`). While that switch is off, the key's reference is refused,
  every answer it reads leaves the reference out
  (`answerWithoutHiddenOrigins`, applied where the content, Drafts and
  snapshot routes answer), and a list filtered by that Page is refused. A
  Page that no switch may open names `null` (the Recording Hub, because
  recordings are private, and the Cert tracker, because it is the owner's
  alone): its reference is refused to every key and left
  out of every answer, whatever switches the key has on. A new
  route that returns content to an agent key goes through the same helper.
- **An action that files or imports by id checks the id itself.** A list
  that offers only some records (live content, say) is not a check: the
  route that acts on an id holds it to the same rule (`accepts` on an
  Ambassador import reader), because a request can name any id.

**The shared services to plug into, and where each list lives.**

| Service | What a Page adds | Where |
|---|---|---|
| Pipeline hand-off | An entry in `ORIGIN_PAGES` (server, with the `labelFields` its `check` reads the name from) and `ORIGIN_RECORD_PATHS` (browser); `SendToPipelineButton` and `PipelinePieces` on the Page, or `RecordPipeline` (the two in one box) when the Page adds nothing of its own to a piece, with its `actions` slot for a Page's own way to start one that lands in the same list (the Recording Hub's "Draft with AI") and its `draft` (a suggested title and a body) for a Page that fills the new draft with an outline (the Cert tracker's "How I passed", which names no spark's text); kept outside any `<form>`, because the button's dialog has a form whose submit React passes up through the component tree | `functions/src/lib/page-links/origin-pages.js` (the list; it imports nothing, so the browser's mirror test can read it), `functions/src/lib/page-links/origin-ref.js` (the check), `frontend/src/lib/pageLinks.js`, `frontend/src/components/admin/shared/pipeline/` |
| The next step once a piece is live | An entry in `NEXT_STEPS` (its label and tooltip; the link is the Page's `ORIGIN_RECORD_PATHS` entry), or a reason in `NO_NEXT_STEP`. `NextStepLink` sits in `TaxonomyChips` beside the "sent from" chip, so every Pipeline list that shows a live piece offers it. "Live" is `isLivePiece`, the same rule as the server's evidence import (`isLiveContent`), which is the public site's `isPublicDocument`, held together by `liveRuleMirror.test.js`; `nextSteps.test.js` fails when a sending Page has neither an entry nor a reason | `frontend/src/lib/nextSteps.js`, `frontend/src/components/admin/shared/NextStepLink.jsx` |
| What was made from a piece, or points at it | An entry in `OUTPUT_SOURCE_IDS` for each kind of record that stores a piece's id, its reader in `OUTPUT_READERS` (the container, a few short fields, the match), and its words and link in the browser's `OUTPUT_PLACES` (`outputPlaces.test.js` fails when the two lists differ). `GET cms/content/{id}/outputs` asks every place at once, each with a limit on rows and time, and stores nothing; a place that fails is answered `read: false`, which a screen shows as "Not read" and never as empty. `PieceOutputsPanel` shows it on the review page and the Editor's Metadata tab, with a checklist of what the piece still lacks. The checklist is advice: the publish step reads nothing from it. A page that deletes one piece asks through `DeletePieceModal`, which lists what still points at the piece and changes nothing about the delete. A record that keeps only an address is not a link by id: the newsletter is matched by address as well, because its weekly build stores no id, and Link hub posts are not listed, because they are kept outside this site. No agent key can call the route | `functions/src/lib/cms/piece-outputs/` (`sources.js` is the list; it imports nothing, so the browser's mirror test can read it), `frontend/src/components/admin/shared/piece-outputs/` |
| Record picker (a pull-down or a search over another Page's records) | A new source touches three places: one entry in `RECORD_SOURCES` in `sources.js` (the Page that owns the records, a label, the lowest role that may list them and the `agentSection` switch that guards them for an agent key, or `null` when the source names no switch, which refuses it to every agent key on this route; `agentSectionOf` in `sources.js` is the one function that answers which, and the route table and `agentKeyIsRefused` both ask it); its reader in `readers.js`, written there in `OWN_READERS` (where the records live, the query, the rule a row must pass, and how a record becomes a row); and the same entry in the browser's copy, `frontend/src/lib/recordSources.js` (`recordSources.test.js` fails when the two differ, apart from a source it names as not offered yet, `NOT_OFFERED_YET`: a source whose rows no screen can use yet stays on the server only, so it never appears in a pull-down that is built from the whole browser list; that list is empty today). Each entry of the browser's copy also says whether its rows can carry a link (`hasLink`, a note of the browser's own that the server's list does not have, and that the test leaves out of the comparison by name, `BROWSER_ONLY_KEYS`); a list of sources for a link field that is built from the whole list reads `LINK_RECORD_SOURCE_IDS`, the ones that can, so a source with no link is never offered where nothing in it could be picked. It gets an entry in `IMPORT_READERS` only if that kind of record should also be importable as evidence, because that list is what the import route files from; such a source is then also added to the list the import buttons are drawn from (`IMPORT_SOURCES`, checklist line 5 below), or it has no button. A form field that names another Page's record renders `RecordPicker` and keeps a reference (the source and the record's id), never a copy of the record. A field that is a link by nature (a talk's slides link, a post's address) is filled from the pick instead, with `PickRecordButton` and its `needsLink` switch: the link is that field's own value, so nothing else of the record is kept, a row with no link cannot be picked, and the field can still be typed into. An image link is picked from the Image Gallery the same way, with `PickImageButton`. Both buttons may sit inside a `<form>`, unlike the Pipeline hand-off button above: their dialog holds no form of its own, and `PickDialogButton` stops and cancels a submit raised inside it at the dialog, so it never reaches the form around the button. A dialog built on `PickDialogButton` that sends a request from a button of its own passes `locked` while that request is out, so Escape, the close button and a press outside cannot close it before the answer is shown. A form can refuse rows for its own reason by passing `blockedReason` (the Link Hub marks a piece that is already a post as "already posted"). A field that can be filled from more than one kind of record gives the button several `sources`; its dialog then has a "From" pull-down (`RecordSourceSwitch`) and tells the form which source the row came from. A form that knows which technology it is about passes `preferredTechnology`, one name or several in order of preference: the filter starts on the first of them that the chosen source names, is worked out again when another source is chosen, and starts on all technologies when the source names none of them. A technology name the server gives is read in the provider list's spelling when that list has the name, whatever its capitals (`frontend/src/lib/recordTechnology.js`), so a certification's lower-case vendor (`azure`) and the `Azure` a talk and a live piece store are one name, in the pull-down, on the rows and in the match; nothing stored changes, and the server's filter already ignores capitals. Any other name must match letter for letter. The search and the technology filter run on the server, through `GET cms/records/{source}`, over at most 500 records of a source read in no promised order. A form that needs one more thing about a record asks for it by name with `fields` (a live piece's `summary`, a certification's `examCode` and `studyGuideUrl`): each source lists its extra fields in `sources.js` (`fields`), `readers.js` says how each is read, and the browser's copy names the same ones. A request without `fields` is answered exactly as before; a name the source does not have is passed over and not refused (an older server ignores the whole parameter too); and the search then also looks in the fields asked for. A form reads an extra field with `recordField`, which answers `''` for a row from a server that does not send it yet. A form names one extra field to show on each row with `detailField`: one grey line under the title, drawn as text, and read out as the row's description so the row's name stays its title, date and technology. The search box says what it searches ("Search titles and summaries"), from one list of words per field, `FIELD_WORDS` in `frontend/src/lib/recordPickerFields.js`; a test fails when a source lists a field without words there. A form that fills several boxes from one pick follows one rule, written once in `frontend/src/lib/pickedText.js` (`textAfterPick`): a pick writes a box only when it is empty or still holds exactly what an earlier pick wrote, so it never replaces what the owner typed, and typing in a box makes it the owner's from then on. The link beside the Pick button is the one thing a pick always replaces. Such a form says what the pick filled and what it left in a `PickNote` under the field, and gives that line's id to its Pick button as `describedBy`, so a screen reader reads the line when focus comes back from the dialog. `PickImageButton` also takes `provider`, to list one provider's pictures, and `description`, for an image that has no box to type a link in. A browser test that presses outside a dialog waits for the dialog's own animation to end first, because on a phone a dialog passes over the corner of the screen while it opens (`frontend/e2e/picker-forms.spec.js`). A reader whose extra field is too large to read for every caller names a second query for it (`fieldsQuery`), used only when that field was asked for; a query shared with the evidence import is never widened for a picker's sake. An extra field is part of the same record, so it adds no new switch, and it is never read from another Page's record. Something large or private in a record (a recording's transcript) is never a row, part of the search or an extra field: the form reads the one record picked, by id, from the owning Page's own route, and that route holds the id to the same rule the list uses (`GET cms/recordings/{id}`, `recording-picks.js`). In the browser that read is `loadRecording` (`recordSources.js`), and the step, read one record by id after a pick, is written once as `usePickedRead`: only the latest pick counts, nothing is handed over after the form has gone, a failed read becomes the form's own sentence, and no copy of what was read is kept. While it reads, the form passes `busy` to its Pick button, which keeps its place and its focus (`aria-disabled`, not switched off) and does not open the list again. What was read fills an ordinary box by `textAfterPick`, and a transcript longer than the form takes is refused whole, never cut. Any route that takes a source name also asks `agentKeyIsRefused` (`agent-access.js`), so an agent key reads a source only when its switch for the Page that owns those records is on, as well as the switch the route itself needs. Today: talks, certifications, live pieces and stored recordings that have a transcript (recordings are in the browser's list too, and are offered only on the interview form); `ImportDialog.jsx` is the first form to use it, and the talk form, the certification editor and the Link Hub's Add a Post form each fill a link from a pick; the newsletter's Add a block dialog fills a block from a live piece, the study guide form takes a certification's exam code, title and study guide link (the link the certification editor's Study guide link box stores), the interview form fills its Transcript box from a stored recording, and the book dialog's cover and the block's image are picked with `PickImageButton`; a list of link rows (`LinkList`, given `pickSources`) fills a row from any source whose rows carry a link (a stored recording has none, so `hasLink` and `LINK_RECORD_SOURCE_IDS` leave recordings out of that list) | `functions/src/lib/record-sources/` (`sources.js` is the list; it imports nothing, so the browser's mirror test can read it), `frontend/src/lib/recordSources.js`, `frontend/src/components/admin/shared/RecordPicker.jsx`, and beside it `PickRecordButton.jsx`, `PickImageButton.jsx`, `RecordSourceSwitch.jsx` and `usePickedRead.js` |
| What a piece of content covers (its `relations`) | A piece keeps one list of references, `{ source, id }`, to the records it covers: a design, a lab, a certification, a talk, another live piece. Only the two words are stored (`cleanRelationRef` drops anything else), each once, and a piece cannot name itself. A save may leave twenty that the caller can see (`RELATIONS_MAX`); the whole stored list is held to forty (`RELATIONS_STORED_MAX`), which a piece reaches only through references hidden from whoever saved. It is saved through the content save (`updateContentItem`) and may be sent on a create; `relations` is on the list of writable fields. A save that names it is written under the version the piece was read at (`ifMatch`), and answers 409 with a fixed sentence and writes nothing when the piece changed in between; the editor then says so and reads the piece again. No other field's save is guarded this way. Each answer names every related record from the record (`functions/src/lib/cms/relations-live.js`: the live pieces named are read by id and every other source is listed once, each record held to the record picker's own rule, nothing written; only a `relations` list on a record with an id is touched, and a test holds the server's source to that one meaning of the name), as `{ source, id, title, url, found: true }`, or `found: false` for a record that is gone, taken down or a lab that is not open, or the bare reference when the source could not be read in time. An agent key is shown, and may name, only the sources its switches open: a hidden source's relations are taken out of what it reads and never read for it, a save that names one is refused and written down (`agentKeyIsRefused`), and what is stored for the hidden sources is kept when the key saves its own list (`relations-save.js`, whose two ways in are `relationsForCreate` and `relationsForUpdate`). The twenty is counted over what the key sent, never over what is hidden from it, so a key cannot count hidden relations. The public answer for one published piece carries a related record only when the record is itself public. `relations-public.js` has one entry for each relation source (`PUBLIC_SOURCES`) and a source with no entry answers nothing, so a new relation source is not public until its entry is written; a test fails when one is missing. A live piece, a built-in design and an open lab are public by the record picker's own rule. A certification or a talk is public only when it is in the PUBLISHED snapshot (`_snapshots`, what the owner's Publish button writes and the public pages read), by the name and link in that snapshot, never from the live record: a record ticked for display, or renamed, is not named to visitors before it is published. The stored list is never sent as it is, and no public page shows it yet. The other direction is one read, `piecesRelatedTo` (`relations-backlinks.js`): the live pieces that name a record, served by `GET cms/records/content?relatedSource=&relatedId=`, whose answer says which record it was asked about (`relatedTo`) so a page can tell an older server's whole list apart. A source is added to `RELATION_SOURCE_IDS` on the server and in the browser's copy (`relations.test.js` fails when the two differ); a stored recording is never one. A form edits the list with `RelationsField`, and `RelationsEditor` is the field with its own Save (the review page); `RelatedPieces` shows the other direction (today: a talk's edit form) | `functions/src/lib/cms/relation-rules.js` (the list and the cleaner; it imports nothing), and `relation-targets.js`, `relations-live.js`, `relations-save.js`, `relations-public.js`, `relations-backlinks.js` beside it; `frontend/src/lib/relations.js`; `frontend/src/components/admin/shared/RelationsField.jsx`, `RelationsEditor.jsx` and `RelatedPieces.jsx` |
| Records that are kept as code (built-in designs, labs) | The built-in reference designs and the labs are code in the website's half of the repository, so the server cannot read them when it runs. It reads a short list instead, written by a script: `functions/src/lib/cms/built-in-records.js` (each design's id, title, provider and page path; each lab's id, title, provider hubs, status and page path). After adding, renaming or moving a design or a lab, run `node scripts/write-built-in-records.mjs` in `frontend/`; `builtInRecordIndex.test.js` fails until the file matches. A record source of this kind gives its reader `docs` (a function that answers the records) in place of a container and a query, and no database read is made for it. `designs` lists the built-in designs only; a design written in the admin and published is a live piece and is picked from `content`. When such a piece is published at a built-in design's own address, the picker leaves the built-in one out (a reader's `offered` rule, which narrows the picker's list alone; a relation that already names it is still named). `labs` lists only labs that are open (`available`); a lab that is not open is never a row, so it cannot be picked, and a relation that names one reads as `found: false` and is left out of the public answer. The two import routes of the evidence import open only for the sources the import files from (`IMPORT_SOURCE_IDS` in `sources.js`, held to `IMPORT_READERS` by a test), never for a source that is only picked from | `frontend/src/data/builtInRecordIndex.js`, `frontend/scripts/write-built-in-records.mjs`, `functions/src/lib/cms/built-in-records.js`, `functions/src/lib/record-sources/readers.js` |
| Doc Vault files (choose, upload or look at a stored file from another Page) | Keep a reference, `{ documentId, attachmentId }`, never a copy of the bytes. `useVaultFiles` reads the list and stores a new file, `VaultFilePicker` is the dialog, `FilePreviewDialog` shows one, and `refOf`, `refKey` and `entryFor` in `vaultFiles.js` make and compare references. The server keeps a reference only in a field whose cleaner names it (`cleanFiles` in `ambassador/fields.js` does). The routes need the publisher role, so a Page open to editors says what an editor can do instead. A kind of file is added in `file-kinds.js` on the server and in `FILE_KINDS` in `docVault/attachmentsModel.js` (a test fails when the two differ). On the server a reference may also be `{ documentId }` alone, for a text document (`cleanVaultRef`), and the list route's `documents` names the text documents (its presence tells a browser that the server keeps such a reference, so the picker offers text documents only then). In the browser a text document is a row shaped like a stored file (`documentRow`, `libraryRows`, `isTextRef` in `vaultFiles.js`), so one picker, filter and preview serve both. `POST cms/doc-vault/{id}/scan` (`scan.js`) reads one document for a form and suggests values for its fields: Microsoft Foundry only with no fallback provider, publisher role, closed to agent keys, and it saves nothing; the form's own save keeps what the owner accepts. A form that is filled this way uses `useDocumentScan` (reads each added document, one at a time; a 404 or 405 with no code is a server without the route and leaves the form usable) and the one fill rule in `scanFill.js` (`fillBoxes`): a reading writes a box only when it is empty or still holds what the same document wrote, never over typed text or another document's fill. After a reading, a box still empty is marked with the `needed` prop of the fields in `ambassador/Parts.jsx` (light yellow and the words "Still needed"). The name a record keeps with a reference is only what the file was called when it was chosen. A screen shows the name the vault gives today, read with `liveName` from the vault's list (which the screen reads each time it is opened) (or `shownEntry`, which also fixes the kind from the entry as kept, so a new name never changes the preview or the download's extension), and falls back to the name kept while that list is loading, could not be read, was cut short before the row, no longer has the row, or comes from a server that does not list text documents. Nothing writes the live name back, and a save sends the entry as kept. Only a text document's name can change today (it is its title); the vault has no route that renames a stored file. Used by `FileShelf`, the application packet (`Packet.jsx`) and the certification editor's `EvidenceDocs.jsx`. A screen that does not read the vault's list gets the name from the server instead: an evidence row's "From the record" list (`FromRecord.jsx`) is answered by `functions/src/lib/ambassador/record-file-names.js`, which asks `functions/src/lib/doc-vault/current-names.js` for the titles of the text documents named, in one query for a whole answer, and puts each in the entry's `name` in the answer only. The kept name is answered when the document is in Trash or deleted or the read fails, and always to an editor or an agent key: only a signed-in person with the vault's own role (`DOC_VAULT_ROLE`) is answered the current title. Nothing is written, and a stored file's name is answered as kept. A route that renames a stored file must add the file's name in `current-names.js`. Nothing in the vault is public, with one exception (ADR 0054, owner decision 2026-12-26): a stored file that the owner ticked **Public** on a certification's Evidence row is served to visitors by one anonymous route, `GET public/certifications/{certId}/evidence/{documentId}/{attachmentId}` (`functions/src/lib/certifications/public-evidence.js`). On every request it checks the stored records (the certification is displayed, that exact reference is ticked, the document is not in Trash, the kind is one a browser shows: `VIEWABLE_KINDS`, mirrored in the editor's `evidenceDocsModel.js` and the Certifications page's `certifications.js`) and answers the same 404 for everything else. Only the publisher role may tick a vault file (`makesDocumentPublic` in `cert-evidence-files.js`, asked by the certification save); a text document cannot be ticked. The published certification list carries ticked items only (`withLinksOut` in `snapshots-publish.js`). Another Page that wants a vault file shown publicly is a new owner decision, never a reuse of this route. Today: the application window's Documents and an evidence item's Files on Ambassador, both drawn by `FileShelf`. The certification editor's Evidence box keeps references too ("From Docs", `certifications/EvidenceDocs.jsx`), in the certification's `evidenceFiles`, cleaned by `admin-crud/cert-evidence-files.js`; the reference's shape is checked in one place for every Page, `functions/src/lib/vault-ref.js` (`cleanVaultRef`), which stands outside the vault's own folder because it reads nothing of the vault. A document's category is a folder: one of the built-in ones, or one the owner added (at most 30, kept in one record of the vault's own store, `folder-store.js`; `POST cms/doc-vault/folders`, `.../folders/remove` and `.../folders/rename`, publisher, closed to agent keys). A rename moves the folder's documents to the new name on the server, at most 100 a request (`folder-rename.js`); the page asks again until the answer says `done` (`renameUntilDone` in `docVault/folderRenameModel.js`), a folder whose rename stopped part-way is marked `renaming` in the list answers and still counts and shows its documents (`folder-notes.js`), only a coded refusal in the 400s means "nothing was changed" (`nothingWasChanged`), and a page that holds a folder name (a filter, an open form) moves it to the new name itself (`useFolderActions.js`). The list answers (`cms/doc-vault` and `cms/doc-vault/files`) carry `folders`, and a pull-down of categories reads it with `foldersOf` (`docVault/foldersModel.js`, the page's folder rules), which falls back to the built-in ones for a server that sends none; never offer a fixed list. A folder name is kept in one spelling (Unicode NFKC) and refused when it holds an invisible character, on the server (`folders.js`) and in the page alike. A document may always be saved with the category it already has, even when that folder is gone (`foldersForDocument`), and a form's pull-down then offers it (`categoryOptions`). A folder name is the owner's private text: an audit row says `own folder` (`auditCategory`) and no log line carries one. `POST cms/doc-vault/{id}/notes` (`notes.js`) reads one stored file and answers short notes for the Notes box, saving nothing; it is the one vault route that may send a document outside this site's Azure subscription: its task, `documentNotes`, is locked to the Claude API first and Microsoft Foundry second (owner decision 2026-12-24), while `scan` stays Foundry only. That task alone moves on to the second provider when the first refuses the request itself (`failoverOnRequestRefusal` in `ai/tasks.js`); do not give the flag to a task whose providers would all refuse the same request. Its fill rule is the pick rule (`isOwnText` in `pickedText.js`): typed text is never replaced without the owner pressing a button | `functions/src/lib/doc-vault/files.js`, `functions/src/lib/doc-vault/scan.js`, `frontend/src/components/admin/shared/vault-files/` |
| Dashboard "waiting on you" list (the Decision Center) | A source in `OTHER_SOURCES`, and its labels in `decisionCenterModel.js`. A Page that is the owner's alone marks its source `ownerOnly`: nobody below the source's role is then told that it exists, where any other source is named under "Not shown for your role" (the Cert tracker's, `cert-tracker/decision-source.js`) | `functions/src/lib/decision-center/sources.js` |
| Calendar | A collector in `COLLECTORS` and a kind in `CALENDAR_KINDS`; a second kind that one collector also emits goes in `KIND_COLLECTOR`, and a source only some roles may see goes in `OWNER_ONLY_SOURCES` (the owner's events to attend, #2228, and the Cert tracker's dates, #2436) | `functions/src/lib/calendar/collectors.js`, `functions/src/lib/calendar.js` |
| Telegram reminders | A row provider: an entry in `REMINDER_PROVIDERS`, its id prefix and reserved rows in `PROVIDED_ROWS`, the same prefix in the Reminders tab's `ROW_KEEPERS` (a test holds the two lists together), and a sync built on `syncProvidedRows`, which keeps the timer's stamps, writes under `ifMatch` and never lets an editor's save change a kept row. Each `PROVIDED_ROWS` entry also names its `agentSection` (an agent key with that switch off does not see the rows, or the alerts sent for them, `reminders/agent-visibility.js`) and `ownDashboardSource` (true when the Page lists the same items on the Dashboard itself, so the reminders source skips them), and `ownerOnly` for a Page that is the owner's alone (an editor then sees neither the rows nor the alerts sent for them). Today: the credential register, Ambassador, the server deploy check (`server-deploy/reminder-rows.js`, #1971, one row while server code on `main` waits for a deploy) and the Cert tracker (`cert-tracker/reminder-rows.js`, #2436, one row for each exam date and voucher deadline) | `functions/src/lib/reminders/providers.js`, `functions/src/lib/reminders/provided-rows.js`, `functions/src/lib/reminders/settings.js`, `frontend/src/components/admin/platform-settings/RemindersTab.jsx` |
| What a Page needs from the owner, worked out once | One pure function that turns the Page's records into dated items, read by both its Dashboard source and its reminder rows, so the two cannot disagree (Ambassador's is `ambassadorAttention`, the Cert tracker's is in its own `attention.js`) | `functions/src/lib/ambassador/attention.js`, `functions/src/lib/cert-tracker/attention.js` |
| A note in the Second Brain, started from another Page | A link built with `frontend/src/lib/brainCapture.js` (as `certCapture` does): `?capture=new` opens a new note with its title, tags, first line and source filled in, and saves nothing by itself. The text travels in the router's state, never in the address, because an address is kept in the browser's history. A Page that wants the note's id back names its record in `returnTo`, and `handBack` in that file sends the id through that Page's own route (today only the Cert tracker's); the id is kept on the sending record, the note's text never is | `frontend/src/lib/brainCapture.js`, `frontend/src/pages/admin/brain/useCapture.js` |
| Alert settings (what is sent to Telegram, when, and to where) | Every one is found from Platform settings → Alerts and reminders: its form is drawn there, once in the whole site, or it is a row in `ALERT_PLACES` that links to the Page that keeps it. A Page that shows alerts carries the `AlertSettingsLink` line | `frontend/src/components/admin/platform-settings/AlertSettingsTab.jsx`, `alertPlaces.js` beside it, `frontend/src/components/admin/shared/AlertSettingsLink.jsx` |
| Telegram alerts | `createNotifier().notifyTelegram` with a `source` per thing, so its 15-minute cooldown is per thing | `functions/src/lib/notify.js` |
| How an Ambassador program is joined, its tiers and its points | A program is data, never a branch on its id. `joining: { model: 'member', since }` means the membership is held from the first day: its state is Active with no application, and no application date of it reaches the Dashboard, the Calendar or Telegram (`null` is "by application"). `scoring: { unit: 'credits', tiers }` names tiers by points, added up over the calendar year. The two are separate. A program's points sheet is read by the `program-points` reader (one program for each import; a second import updates and never adds twice); a new kind of sheet is a new entry in `CSV_READERS`, mirrored in `CSV_IMPORTS`. A built-in program that leaves the catalogue is added to `RETIRED_SEED_IDS`, which marks its stored copy deleted unless it has an application | `functions/src/lib/ambassador/joining-rule.js`, `points-reader.js`, `points-import.js` and `seed-retire.js` beside it, `frontend/src/components/admin/ambassador/membershipModel.js` |
| Background work | A job type through `registerJobType` | `functions/src/lib/job-model.js` |
| Telegram commands | One entry in `COMMANDS` | `functions/src/lib/telegram/commands.js` |
| Agent keys (Koda's, Claude Publisher's, Claude Network Guy's and Hermes's, one list) | Nothing: an agent key uses the same routes, through its own key, switches and allow-list. Each key is a row in `AGENT_KEYS` with its own record, switches, tab on the Agents page and audit rows; a check on an agent key reads that key's own record (`agentSwitchesOn(store, user.agent)`), never another's. Owner decision 2026-12-01 ([#2010](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2010)): the Second Brain's switch covers everything the Second Brain indexes, stored recordings and their transcript text included, because an agent is meant to be able to read the Second Brain to combine drafts, ideas and the rest. Every other way to a recording stays closed to an agent key: the record picker's `recordings` source names no switch and is refused to every key, and `cms/recordings` has no row in the key table (ADR 0038, the amendment of 2026-12-01); the Recording Hub's `ORIGIN_PAGES` entry names no switch either (`agentSection: null`), so a key can neither send nor see the `originRef` of a piece written from a recording. An AI draft from a recording also carries the recording's id in its older `sourceRecordingId` field; since the owner's decision of 2026-12-04 ([#2096](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2096)) the same clean-up leaves it out of what a key reads on the content, Drafts, snapshot and Decision Center routes (`hiddenFields` on the Recording Hub's entry), no save may set it, and a new AI draft no longer takes the recording's title ("Untitled draft" when the model gives none or echoes it). Older drafts may still carry their recording's title (not back-filled, the owner's call). A new capability starts off for every key, Koda's included, until its row's `switchesOnWhenMade` lists it (ADR 0047) | `functions/src/lib/agent-content/agent-keys.js`, `functions/src/lib/agent-content/admin-access.js` |

**Built so far, and still to come.** Phase 1 of #1886 built the Pipeline
hand-off with Ambassador as its first Page: "Draft a piece" on a held
program's card and in the details of any program that is switched on, the
program's pieces with their stage, "File as evidence" once a piece is live,
and the "sent from" chip across the Pipeline. Phase 2 put Ambassador's dates
and activity requirements on the Dashboard (from each program's own lead
times), the Calendar (each item opening its application) and Telegram
(through the list of reminder-row providers, with the credential register as
the first). Phase 3 joined Speaking and Certifications to the Pipeline
hand-off: an "In the pipeline" box (`RecordPipeline`, the shared box for a
Page that adds nothing of its own to a piece) under a stored talk's edit
form and under a saved certification's editor, with "Draft a piece" and the
record's pieces; both Pages are in `ORIGIN_PAGES` behind the Spotlight
switch, and `?talk=` and `?certification=` open the record the chip links
back to. Phase 4 built the next step: once a piece another Page sent is
live, a link beside its "sent from" chip offers that Page's follow-up ("Open
the program" for Ambassador, which opens the program's details where the
piece is recorded as evidence), from one list (`NEXT_STEPS`) and one live
rule (`isLivePiece`). Speaking and Certifications are in `NO_NEXT_STEP`:
once their piece is live nothing is left to do on the record, and a link to
the same place as the "sent from" chip would save nothing. The second way,
related items, is met by what already exists: each Page lists its pieces,
each piece names the Page and record it came from, and Ambassador's evidence
links published pieces to programs. No separate "related" panels were added,
because they would save the owner no step ("Join only where it helps the
owner"). Phase 4 of #1951 adds the Recording Hub as a sending Page, in two
pull requests because the website deploys on merge and the server does not.
The server half put the Recording Hub in `ORIGIN_PAGES` (a stored recording,
labelled by its title and never its transcript, closed to every agent key),
and the AI's "draft from the recording" route writes `originRef` instead of
marking the recording `routed`. The website half gives each card under
Stored recordings an "In the pipeline" box (`RecordPipeline` with the
recording's reference, plus "Draft with AI" in its `actions` slot, so both
ways to start a piece land in one list), opens a recording at `?recording=`
(read from the router, because Create Content sets it while the Page is
open), and replaces the old full-screen routing box. The Recording Hub is in
`NO_NEXT_STEP`. Events (#2228) and Speaking are one system: an event
on the owner-only Events page lists its talks on Speaking and, for each, the
Session Catalog sessions given there (`talks` on the event,
`functions/src/lib/attend-events/talk-links.js`). The link is kept on the
private event only, never on a talk, because a talk can be published; each
side links to the others (`?event=`, `?talk=`, `?session=`), and the two
hand-offs (an event from a talk, a talk from an event) use ids worked out
from their source, so a second press finds the first result. Each of those
hand-offs copies the shared facts once, and after that the event and the
talk each keep their own. They are not kept in step by the server, because a
talk can be published and nothing about an event may reach it unasked.
Instead the Events page compares the two each time it is opened and says
where they differ, beside the talk, with a button for each direction
(`frontend/src/pages/admin/events/talkDrift.js`): the talk's day when it is
outside the event's days, and the event web page when both have one. The
name and the place are not compared, because each page words them its own
way. The note is on the Events page only (Speaking is open to editors, who
may not read Events). A Page that copies facts at a hand-off does the same:
it compares only what can be compared without a false alarm, shows the
difference on the Page whose readers may see both records, and writes the
other record only through that record's own save, under the version it
read. A piece of content can also say what it covers: its review page has
**Related records**, a list of links to designs, labs, certifications, talks
and live pieces (the `relations` row of the table above), the built-in
designs and the open labs can be picked like any other record, and a talk's
edit form lists the live pieces that name the talk. No public page shows a
piece's related records yet, and frameworks, designs, certifications and
labs do not yet list the pieces that name them on their own pages.
The Cert
tracker (#2436) is owner-only too, and joins the flow at four points: the
Pipeline (`ORIGIN_PAGES` with `agentSection: null`, and `NO_NEXT_STEP`), the
Calendar, the Telegram reminders and the Dashboard list. Its **Mark as passed**
creates or updates the entry on Certifications and never sets `display` to true, so
a pass cannot make a certification public; that stays the owner's own tick on
Certifications ([runbook](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/cert-tracker.md)).
Still to come,
in later phases of #1886: hand-offs from the other Pages. Until a phase is merged, do not describe its part as working.

**Checklist: adding a Page, program or request type to the flow.** Go down
it in the pull request and say for each line *done* (with the file), *already
correct*, or *does not apply* (with the reason), as the credential checklist
above does.

1. **The Page exists in the nav registry** (`adminNav.js`), so its name,
   icon and route are known everywhere. Its label is three words at most,
   and if it has Tabs they are in its own `tabs.js`, given to `HubTabs`.
2. **It can be opened at one record** through a named `LINK_PARAMS`
   parameter, read with `linkedId` or `useLinkedItem`, or with the router's
   search parameters when the link opens an editor, which then drops the
   parameter when it closes (so a reload does not open it again). A link
   that opens a box rather than an editor keeps the parameter (the
   Recording Hub's `?recording=`, which marks a card and opens its "In the
   pipeline" box).
3. **If it needs content written:** it is in `ORIGIN_PAGES` with a `check`
   that refuses a missing or deleted record, an `ideaOrigin` the taxonomy
   ships and the `agentSection` switch that guards it for an agent key (or
   `null` when no key may read the Page), and in
   `ORIGIN_RECORD_PATHS`; it uses `SendToPipelineButton` and
   `PipelinePieces`, not its own draft or publish code.
4. **If a piece from this Page has a natural follow-up once live:** an
   entry in the next-step list (`NEXT_STEPS` in `frontend/src/lib/nextSteps.js`),
   or a reason in `NO_NEXT_STEP` when it has none.
5. **If a form field names a record another Page holds:** it uses
   `RecordPicker` and stores a reference, not a copy. A field that is a link
   by nature is filled from a pick with `PickRecordButton` (or
   `PickImageButton` for an image link) and stays a field that can be typed
   into; the field and its button sit together in a `PickRow`. A list of
   link rows gets its Pick button by giving `LinkList` its `pickSources`: a
   pick fills a row with the link, and the title as its label when the label
   is empty, and a record whose link is already a row cannot be picked
   again, nor any record once the list holds the 50 links the server
   keeps. A record that is to be recorded as evidence is never picked into
   a form field: it goes through the evidence import, which keeps a
   reference and a dated snapshot, records each record once, and reads the
   record's facts live from then on (the rule "A record is kept once",
   above) (an
   application's "Attach from Pages" does this in place, then attaches the
   rows; a row attached that no requirement lists is shown under the
   checklist as "Also attached", so it can always be seen and unticked).
   A kind of
   record that
   is not on offer yet is added in three places: `RECORD_SOURCES` in
   `sources.js`, its reader in `readers.js`, and the browser's copy in
   `frontend/src/lib/recordSources.js`. It is added to `IMPORT_READERS` as
   well only if it should also be importable as evidence. In that case it
   is added in two more places in
   `frontend/src/components/admin/ambassador/ambassadorModel.js`:
   `IMPORT_SOURCES`, the list the import buttons are drawn from, and
   `EVIDENCE_SOURCES` with its label in `SOURCE_LABELS`. Without the first
   there is no button, and the import would be reachable only by calling
   the API.
   A field that says what a piece of content covers is not a pick into a
   field of its own: it is the piece's `relations` list, edited with
   `RelationsField`, which keeps references and reads each record's name
   live.
6. **If the owner must act on something by a date:** a Decision Center
   source, a Calendar collector, and Telegram through the reminders sheet,
   each linking to the record.
7. **If a step may be repeated:** it is safe to repeat (a fixed id, a
   conditional write, a button disabled while busy), and a test shows the
   second try changes nothing.
8. **Roles:** every new route asks for the same role the target Page would,
   and the agent allow-list is checked for anything it should or should not
   reach.
9. **Tests** cover the server check, the browser mirror, and the hand-off
   from the Page's own test file.
10. **This section** is updated if the change adds a rule, a list or a
    service.

## Public text about Ambassador and community programs

Owner instruction 2026-11-25. This repository is public, and the programs the
Ambassador Page tracks (community, ambassador and recognition programs) can
read it. Ambassador exists to help the owner plan, write, track and record
genuine contributions faster. Nothing public may read as a way to meet,
shortcut or game a program's requirements.

- **No real program is named in anything a session adds.** Not in a pull
  request title or description, an issue, a commit message, a review reply,
  a code comment, a test name or fixture, a changelog entry or a document.
  Tests and examples use made-up programs ("Example Program",
  `program-example`). Refer to the owner's own program tickets by number
  only. The program catalogue the Page ships with (its seed data) is product
  data. It changes only through an owner's catalogue request (next
  subsection), and it is not described elsewhere.
- **A program may be named only where there is no other option.** Owner's
  refinement, 2026-11-30, answering
  [#1995](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1995).
  In the owner's words: "you can use the program name if we don't have
  another option, but don't be deliberate and never time it to work being
  completed (drafts, blogs, recordings etc)". So the default above stands:
  made-up names in tests and examples, and no program named where the text
  can be written without it. A name is acceptable only where the text
  cannot be written without it. It is never chosen on purpose, and it is
  never placed beside, or timed with, a statement that a draft, a blog, a
  recording or any other piece of work was finished. (How a session reads
  the owner's sentence is the session's reading; the quoted words are the
  instruction.)
- **Describe the work, not the requirement.** Say "plan and track
  contributions", "an activity requirement", "requirement not yet met this
  period" and "record a published piece as evidence". Never "quota", "the
  minimum to stay active", "keep status", "short quarter" or anything that
  frames the goal as the count rather than the contribution. This includes
  text the product itself shows (reminder titles, Dashboard items, messages).
- **The content agent and Ambassador are never mentioned together in public
  text.** Whatever the code lets an agent key do on any Page, documentation,
  changelog entries, pull requests, issues and code comments describe agent
  access in general terms ("an agent key", "its switch for that Page") and
  never as producing content for a program. The owner briefs the agent
  privately.
- **Nothing in a test or example implies counting the same work twice,**
  filing unpublished work, or backdating evidence; the code refuses all three
  and the text should never suggest them.
- **Check before every push.** Search the diff and the text of the pull
  request, issue or comment for program names and for the words above, and
  fix what is found before it is posted. Text already posted is edited, and
  the owner is told what was public and for how long.

### Tracking program requests and program tasks

Owner instruction 2026-12-05: every program item is tracked, managed and
found in one way. Each carries the `ambassador-program` label (with
`Ambassador`), and the open ones are listed at
[issues labelled ambassador-program](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues?q=label%3Aambassador-program).
There are two kinds.

- **A catalogue request** adds or changes one program in the built-in list
  (`functions/src/lib/ambassador/programs.js`). It starts as the
  **Ambassador program request** issue form
  ([`ambassador_program.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/ISSUE_TEMPLATE/ambassador_program.yml)),
  which applies the label. The `@claude` workflow may make a
  `claude/issue-<n>-…` branch for it; a session then opens one pull request
  per request, titled `Ambassador programs: add <program> (#<issue>)`, with
  `Closes #<issue>` in the body and the same labels, brings it up to date
  with `main`, reviews it and merges it like any pull request. Facts the
  owner adds later on the issue go into the same pull request. Requests
  touch the same list and test counts, so they are stacked
  (each branch merges the one before it) or merged one at a time.
- **An owner-action task** is something only the owner can do for a program
  (an application, a pitch, a quarter's contributions). It also carries
  `owner-gated`. Owner instruction 2026-12-06: the session's job is to give
  the owner what they need to do it, a working way to do it on the site or
  the documents themselves, and then to close the ticket. Documents go in
  the [Doc Vault](https://hybridcloudworks.com/admin/doc-vault) (a letter,
  an application, form answers, notes) or, for an article, on the
  [Drafts](https://hybridcloudworks.com/admin/drafts) page, each with
  `[OWNER: …]` where only the owner can fill something in. Once they are
  filed, the session closes the ticket as completed, with a one-line comment
  saying the material is prepared privately in the admin portal. Sending,
  publishing and the outcome are the owner's, done in their own time, and
  are not tracked on GitHub: no status comments, no reminders, no follow-up
  ticket. A session never sends anything, applies or acts in the owner's
  name, and never puts personal data, a member-only link or a private
  detail in the comment.

## Everything named to the owner carries its link

Owner instruction 2026-10-25, given after being told to decide "the copyleft
policy" with no link and spending five minutes looking for it. The owner has
asked for links more than once, so this is a step to follow every time, not
something to remember.

- **Every message to the owner links each item it names that the owner might
  have to find, open, decide or change, in the same sentence that names it.**
  That covers an issue, a pull request, a workflow run, an alert, a review
  thread, a settings page, a dashboard, a document, a file in the repository
  and an open decision. Link it again in the next message even if an earlier
  message already did: each message is read on its own, often from a phone.
  Not "the copyleft policy is still open" but "the copyleft policy (item 2 on
  [#1367](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1367)) is
  still open".
- **This is different from "Link the source" above.** That rule links
  documentation that explains a thing. This one links the thing itself, the
  place the owner has to go. For a settings page it is the same URL the
  browser rule in the next section asks for; keep the two in step.
- **For a file in the repository, link it on the branch where it exists
  today, and say which branch that is.** A link to `main` fails for a file that
  only exists on an unmerged branch.
- **Where no link exists, say so and give the nearest one.** If the vendor
  publishes no page for a setting, say that in one clause, link the closest
  page that was found in the session, and give the clicks from there. The rule
  about links found rather than rebuilt from memory, in "Link the source",
  still applies.
- **Check before sending.** Read the whole message once. For every item it
  names (an issue, pull request, workflow run, alert, review thread, settings
  page, dashboard, document, file or open decision), check that its link is in
  the same sentence, and add any that are missing. Do this for the closing
  summary (completed, my next steps, your next steps) first, because that is
  where the owner acts.

## Use the specialist agents

Owner instruction 2026-10-25: the specialist agents were not being used as
much as they should be.

- **Before opening a pull request, and whenever asked to review or audit
  something, hand it to the matching agent below, then act on what comes
  back.** Do the same for design and build work in these areas.
  - Docker images, the Dockerfiles and GitHub Actions workflows (the
    repository's automated jobs) that build them, and the software and base
    images an image is built from: `docker-senior-engineer`,
    `container-security-reviewer` (review only), `container-build-verifier`
    (runs the builds and checks).
  - GitHub Actions workflows, rulesets (the repository's merge rules), branch
    rules and Actions security: `github-expert-engineer`.
  - Terraform: `terraform-expert-engineer`.
  - Documentation and runbooks: `cloud-documentation-archivist`.
  - A branch or pull request before it is opened: `infrastructure-pr-reviewer`
    for Terraform, workflow and deployment-script changes; `cloud-prepress-reviewer`
    for an application or Azure change that needs an evidence check before a
    pull request or deployment.
  - **When two agents match, the one whose area most of the change is in takes
    the lead; add a second only when the change really spans two areas.** A
    Dockerfile change goes to `docker-senior-engineer`; a change to the
    workflow that builds it also goes to `github-expert-engineer` for the
    workflow's security. The agent that reviews a branch before the pull request
    is opened is the one for its main area, plus `infrastructure-pr-reviewer`
    when the change is workflow or deployment code.
- **The per-folder points a pre-PR review must check** (#1575). They were
  a review bot's notes until that bot was removed on 2026-11-06 (#1574). Where
  a test or CI check already fails on a violation, it is named and the
  reviewer need not repeat it; the rest no test can read, so the reviewer
  agent is told to check them by name in its briefing, for every changed
  file under that folder:
  - `functions/**` (test and reviewer): log lines are content-free (no
    document ids, tokens, file paths, route values or payloads). Two tests
    hold part of that: `no-raw-error-in-logs.test.js` (an error's own text)
    and `no-ids-in-logs.test.js` (a value named like an id, a person or the
    place a stored thing lives, and a whole value printed with
    `JSON.stringify`). The second reads names, so the reviewer still checks
    what a name does not say: an id held under a plain name (`key`, `name`),
    a route value, and a sentence that quotes text the far end chose. Owner
    decision 2026-11-24
    ([#1802](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1802)):
    a job's id is not logged (the invocation id, the reference number the
    host adds to every line, ties a line to its run), nor is a chat number,
    a refused request's path or a remote server's `Content-Type`; a fixed or
    registered name may be (a provider, a backup run's date, a registered
    tool server), and each line that keeps one is listed with its reason in
    that test's `ALLOWED` list. A write decided from an
    earlier read is guarded with `ifMatch` and handles the 412; an update
    built from request input carries no `undefined` value (`patchDoc` deletes
    the field) and no dotted key (a nested Cosmos patch). Raw errors in
    responses are a test: `no-raw-error-leaks.test.js`.
  - `infra/**` (test and reviewer): replacing or destroying a stateful
    resource is stopped by `prevent_destroy` on Cosmos, Storage, Key Vault and
    the core resources, and the plan is read by `assert-expected-plan` in
    `tfc-plan-check.yml`; the reviewer checks that no change puts a secret
    value into state.
  - `lab-host/ansible/**` (CI and reviewer): repeatable tasks are
    `ansible-lint --profile production` in `ci.yml`; the reviewer checks that
    `ansible_managed` appears only in a template, never in a copy task's
    content, and that a task that is not repeatable says why in a comment.
  - `frontend/src/pages/**` (test): public pages naming a vendor, tool, model
    or admin-side state fail `frontend/src/public-copy.test.js`; admin pages
    are exempt.
  - `frontend/**` together with `functions/**`, or `frontend/**` calling a
    route or sending a field that merged after the last server deploy
    (reviewer): each changed screen works against the server that is live
    today, or fails in a way that leaves it usable and says so; see "A
    website change must work against the server that is live today" below.
    No test can read which server commit is live, so the reviewer is told to
    check it by name.
  - `docs/**` (reviewer): a command for the owner follows "Owner-facing
    instructions must be runnable" below (PowerShell unless the line above
    says bash, one line, no placeholder, exact URLs). The redaction gate
    covers ids and secrets, not this.
  Workflows and Dockerfiles are linted in CI by actionlint, zizmor and
  hadolint, with the same pinned versions everywhere: here by the
  `actionlint, zizmor, hadolint` job, which `gate` waits for, and in the four
  add-ons by steps at the end of each one's required `lint` job (`build-test`
  in MigrateOrchestrator).
- **For Microsoft and Azure facts, look them up with the Microsoft Learn
  documentation tools (`microsoft_docs_search`, `microsoft_docs_fetch`) before
  answering from memory, and link the page used.** If those tools are not
  available in the session, search and fetch the page on learn.microsoft.com
  with the web tools instead, link what was opened, and say that the Learn
  tools were not available.
- **Brief an agent as you would brief a colleague who has just walked in.** It
  starts with no context: give the goal, what has been ruled out, the files and
  links that matter, and ask for findings with a file and line for each, the
  commands it ran, and anything it could not check. Never put a token, key or
  password in the briefing; say where it is kept instead.
- **In the closing summary, say which agent was used and what it found.**
  The only work done without an agent is a change that touches none of the
  areas above, or a purely cosmetic edit with no change in behaviour (a typo, a
  wording tweak, a corrected link); say so in one line.

## Pre-publish content never goes in this public repository

Owner rule 2026-10-25. This repository is public, and the documentation site
([docs.hybridcloudworks.com](https://docs.hybridcloudworks.com/)) is built from
its `docs/` folder, so anything committed there is readable by everyone as soon
as it merges, long before the owner decides to publish it. An article that is
not finished is the owner's content, and it stays private until the owner
publishes it.

- **Drafts live in two places only: the owner's private vault, in its `Drafts`
  folder, and the admin
  [Drafts page](https://hybridcloudworks.com/admin/drafts)** (the editing
  screen on the live site, behind sign-in). The vault is a folder of notes on
  the owner's own computer, outside this repository, so there is nothing to
  link to for it; the steps to get a draft from the vault to the Drafts page
  are in the
  [idea notes runbook](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/obsidian-idea-notes.md).
  How every file in the vault (drafts included) is named, filed and tagged
  is set once, in the
  [vault convention](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/vault-convention.md);
  follow it rather than restating it.
- **Never commit a draft article, and never open a pull request to hold one.**
  That means no `docs/content/blog-*.md` file other than the two contract files,
  [`blog-template.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/content/blog-template.md)
  and
  [`blog-machine.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/content/blog-machine.md)
  (they describe how articles are written and contain no article text). If a
  test needs a sample article, write a made-up one into the functions tests'
  [`__fixtures__` folder](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/functions/src/lib/cms/__fixtures__)
  instead.
- **The promote script refuses repository paths on purpose.**
  [`scripts/ideas/promote-idea.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/promote-idea.mjs)
  writes a ready idea into the vault's `Drafts` folder and stops with an error
  if that folder is inside this repository, however the path is spelled. Do
  not work around the refusal; fix the vault path instead.
- **A test enforces this.**
  [`docs-content-guard.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/test/docs-content-guard.test.js)
  fails the `functions (azure)` check (the automated job that runs the
  functions tests, listed on every pull request) on any pull request that adds a
  `blog-*.md` file to `docs/content` besides the two contract files, and its
  message says where drafts go instead. It exists because the drafts were
  removed in [#1381](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1381)
  and should not drift back. If it fails on your change, move the file to the
  vault; do not add the name to the test's allowed list.

## Anything unique to the owner lives in the admin portal

Owner instruction 2026-12-05, given after a session posted outreach letters in
issue comments and put the owner's referral link in a source file. This
repository and its issues and pull requests are public; what is unique to the
owner is not. It is housed in the admin portal, behind sign-in, the same way
the owner's articles live on the Drafts page and never in a pull request.

- **What counts.** Anything written by or for the owner personally: letters,
  applications, outreach drafts, cover notes, documents for a programme or a
  company, and the owner's own values such as a referral link or an email
  address. A draft issue report for another organisation's repository is the
  owner's too until the owner files it.
- **Where it goes.** A letter, application or other document goes in the
  [Doc Vault](https://hybridcloudworks.com/admin/doc-vault)
  ([runbook](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/doc-vault.md)),
  category Letter or Application. The owner wants each one available as a
  `.docx` or `.pdf`. Keep the text in the vault: an open document's
  **Download .docx** and **Download .pdf** buttons make either file from it,
  and a finished file can be kept with the document under **Attached files**
  (since 2026-12-06; attaching needs the server deploy that carries it). A
  value the public site shows (a referral link) is an admin setting
  the site reads at run time, never a constant in code. An article goes to
  Drafts, as the next section says.
- **It is written privately.** A session writes the document straight into the
  vault (through the agent key, when its **Spotlight (Speaking,
  Certifications, Ambassador, Doc vault)** switch, `admin.spotlight`, is on;
  the vault has no switch of its own) or hands the
  owner a file to add; it never writes the text in an issue, a pull request, a
  commit, a review reply or a repository file first.
- **The owner's writing guidelines are there too.** `voice.md`, `tone.md` and
  `content-guidelines.md` say how anything a visitor reads should sound. A
  session that writes such words (a page, a label, an article) reads them first,
  through the agent key's `get_writing_guide`, or asks the owner for the files.
  It never copies their text here
  ([Writing guidelines](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/content/writing-guidelines.md)).
- **Public text only points at it.** An issue or pull request may say that a
  letter exists and where ("letter filed in the Doc Vault, titled ..."), and
  what is left for the owner to do. It never quotes the letter, the link or the
  owner's addresses.
- **If it was posted publicly, it is moved and the post deleted.** Save the
  text, file it in the vault, then delete the comment (an edited comment keeps
  its old text in a public edit history, so editing is not enough), leave a
  one-line status in its place, and tell the owner what was public and for how
  long. Git history cannot be rewritten from a session; say so when a file
  held it.

## Owner-facing instructions must be runnable, not descriptive

When telling the owner what to do next, give **commands they can paste**, not a
description of the goal. Specifically:

- **PowerShell by default.** The owner works at a `PS C:\Users\<you>\...`
  prompt. Write PowerShell: `$x = ...` assignment, no `$(...)` command
  substitution, no backtick line continuations pasted into anything but
  PowerShell.
- **If a command must be bash, say so on the line above it.** The owner also has
  Git Bash (`MINGW64`) open and switches between them. Two commands were lost on
  2026-08-30 to bash syntax pasted at a PowerShell prompt and to PowerShell
  backticks pasted into bash — both because the shell was assumed rather than
  stated.
- **Prefer one line.** A multi-line command is a continuation-character bug
  waiting to happen across two shells. Where a value must carry between
  commands, compute it rather than asking the owner to retype it.
- **Never leave a placeholder in a line meant to be pasted.** Not
  `THEACCOUNTNAME`, not `<your-id>`, not `THE_ADDRESS`. The rule is about
  commands, not about prose: naming a shape in a sentence — the
  `PS C:\Users\<you>\...` prompt above, or the `rg-<tier>-site-prod-cus`
  resource-group convention — describes the estate and is fine. A command is
  different, because it gets pasted exactly as written.

  Every name a command needs here is already known. `infra/variables.tf`
  carries the defaults — `stsiteprodcus01`, `func-site-prod-cus-01`,
  `kv-site-prod-cus-01` — and the resource groups in use are
  `rg-stor-site-prod-cus` (storage), `rg-web-site-prod-cus` (function app),
  `rg-sec-site-prod-cus` (Key Vault) and `rg-mgmt-plat-prod-cus` (Log
  Analytics and the action group, in the Management subscription). Look the
  value up and write it in.

  Twice on 2026-08-30 a placeholder shipped and was pasted verbatim:
  `THE_ADDRESS` produced `EmailAddressIsNotValid`, and `THEACCOUNTNAME`
  produced a DNS failure on `theaccountname.blob.core.windows.net`. Both cost
  a round trip, and in neither case did the error describe the thing being
  tested.
- **Prefer the control-plane `az` verb when one exists.** These two read the
  same container, and only the first works on Reader alone:

  ```powershell
  az storage container-rm show --storage-account stsiteprodcus01 -g rg-stor-site-prod-cus -n listenandlearn -o json | ConvertFrom-Json | Select-Object name, publicAccess
  ```

  ```powershell
  az storage container show --name listenandlearn --account-name stsiteprodcus01 --auth-mode login -o json | ConvertFrom-Json | Select-Object name
  ```

  The second is data-plane. It needs a Storage Blob Data role, and it resolves
  `stsiteprodcus01.blob.core.windows.net` — so a wrong account name fails at
  name resolution with `getaddrinfo failed`, before auth or the container is
  ever reached. That is how the `THEACCOUNTNAME` paste above disguised itself
  as a broken container.
- **If a command reads a repository file, say which branch it is on.** A
  command like `az role definition create --role-definition
  '@infra/roles/x.json'` works only if that file exists in the owner's working
  tree. When the file was added on an unmerged branch and the owner is on
  `main`, it does not — and `az` reports **`Failed to parse string as JSON`**
  naming the path, because a value that is neither valid JSON nor an existing
  file falls through to the JSON parser. The error describes the wrong subject
  entirely, which is the expensive kind.

  So pair any such command with the checkout that makes it runnable, or with a
  one-line existence check the owner can read before believing the error:

  ```powershell
  Test-Path infra/roles/static-web-app-deployer.json
  ```

  Cost two round trips on 2026-08-30. The first correction blamed PowerShell's
  splatting operator and prescribed single quotes; quoting was not the problem
  and the quoted form failed identically. Recorded that way because a
  confidently wrong rule in this file is worse than no rule.
- **Avoid `az --query` with brackets.** `[0]` and `[?...]` get re-parsed and
  fail with `] was unexpected at this time`. Use `-o json | ConvertFrom-Json`
  and filter in PowerShell.
- **Anything done in a browser needs the exact URL**, deep-linked to the page
  holding the setting — not "go to Settings and find X".

State what a successful result looks like, so the owner can tell a real failure
from a reporting failure without asking. That distinction has been the expensive
one: on 2026-08-30 the Azure portal reported a test as failed while the email
arrived, and a timer script reported 57,581 invocations where the query returned
two rows.

## Pull requests open ready for review, not as drafts

Owner decision 2026-09-05. Every PR opened from a session was arriving as a
draft, and the owner had to flip each one to ready for review before merging
— a round trip that from a phone is the whole cost of the PR. GitHub has no
repository setting that forces this; it is chosen by whoever creates the PR,
so it is recorded here, where every session reads it.

- **The merge signal.** A session merges its pull request when every
  required status check is green on its current head, every review
  conversation is answered and resolved, and the pre-PR
  specialist agent review (see "Use the specialist agents") is done and its
  findings worked. Copilot's review is worked when it comes, within the
  three-round cap, and code scanning is checked on the pull request and on
  `main` after the merge; the bullets below say how. (The CodeRabbit review
  bot was removed on 2026-11-06, #1574, and is not used; restoring it would
  mean bringing back its settings file from git history, the
  [last version](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/0951d574373fcfe0be973a7e51c0d71e0eb585b9/.coderabbit.yaml),
  and writing its rules back into this file.)
- **A website change must work against the server that is live today.**
  Added 2026-11-30 after
  [#1964](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1964)
  ([#1971](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1971));
  proposed by a session, not an owner instruction, so the owner may change
  it. A merge deploys the website by itself (owner decision 2026-11-09,
  [#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613)).
  It does **not** deploy the server code (the Azure Functions app):
  that is a manual run of
  [`deploy-functions.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml),
  approved by the owner in the `production-backend` environment (a GitHub
  setting that holds a run until a named person approves it, or until an
  administrator of the repository starts it without an approval). So for
  minutes or days after a merge, the new website talks to the older
  server. #1964 added a route and changed a dialog to call it in one pull
  request; the live dialog then asked for a route the live server did not
  have. Three things follow:
  - **Before opening a pull request that touches `frontend/`, ask what
    each changed screen does against the server as deployed.** This line
    (bash), run on the branch after it has been brought up to date with
    `main`, finds the commit the last successful server deploy ran on and
    lists the server files that differ between it and the branch. Those
    are the ones that will not be live when the website is:
    `SHA=$(gh run list --workflow deploy-functions.yml --limit 100 --json headSha,conclusion --jq '[.[] | select(.conclusion=="success")][0].headSha // empty'); if [ -n "$SHA" ]; then git fetch -q origin main; git diff --stat "$SHA"..HEAD -- functions/; else echo "no successful server deploy in the last 100 runs"; fi`
    No output means the branch asks nothing of the server that is not
    already live. It compares with the branch and not with `main`,
    because the branch's own server changes are the ones that matter (in
    the #1964 shape `main` was level with the deploy and the pull request
    was not). It reads the newest 100 runs and picks the first that
    succeeded, and says so when there is none, so an empty answer is never
    mistaken for "level"; the `--status` filter is not used because it
    lagged a real run on 2026-11-05, #1564. Each changed screen
    must either work, or fail in a way that leaves the screen usable and
    says so: a form sends a new field only when the owner changed it
    ([#1969](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1969)),
    a picker shows "could not read the list" and the field still takes
    typed text
    ([#1980](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1980)).
    When a screen cannot be made to tolerate the older server, the server
    code goes in its own pull request and is merged **and deployed** (the
    owner's run of `deploy-functions.yml`) before the website pull request
    merges. Merged is not deployed: on 2026-11-30 the website from #1964 was
    live about 3 hours 20 minutes before the server it needed.
  - **The description says it.** Under "Scope and impact", one line:
    "Works against the server that is live today?" with yes, or what is
    limited until the server deploy.
  - **After a merge that changes `functions/`, the closing summary gives
    the owner the deploy as numbered steps** (the workflow's link, the
    **Run workflow** button on `main`, then **Review deployments** and
    **Approve and deploy**), and says what stays limited on the live site
    until then. A session may start the run only if the owner has said so
    for that run; the safety check refused a session's own start on
    2026-11-30, and that refusal is not worked around. The approval
    (**Review deployments**, **Approve and deploy**) is the owner's own
    click: a session never approves a deploy and never uses the
    administrator's "start all waiting jobs". GitHub cannot tell the owner
    from a session on the owner's computer, so this file is what holds it.
  - **A server deploy is started only once `main` is green at the commit
    it will deploy.** Owner instruction 2026-12-25. On 2026-12-24 two
    deploy runs
    ([one](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/51665114354),
    [two](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/51678724093))
    were started seconds after a merge, while the `CI` run on that commit
    was still going. Both `CI` runs ended green, so nothing broke, but the
    deploy had not waited to find out. So before starting a run of
    `deploy-functions.yml`, read the `CI` run on the head of `main` with
    this line (bash):
    `gh api "repos/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1" --jq '.workflow_runs[0] | "\(.head_sha[0:8]) \(.status) \(.conclusion)"'`
    Start the deploy only when it prints the head's commit followed by
    `completed success`. (Since 2026-12-30 a merge's run covers the jobs
    for what the merge changed, and only when the run before it was green,
    so a green run still means every job is green back to the last run that
    ran everything. This line does not read the nightly full run, but the
    deploy's own step does: it refuses while the newest full run of
    `ci.yml` on `main` is a failed one, until a full run is green again,
    which **Run workflow** on `main` gives in 11 to 14 minutes.)
    `in_progress` or `queued` means wait. `cancelled`
    is unusual since 2026-12-30: a newer push no longer cancels the run on
    an older commit of `main` (each commit has its own run), so it means
    someone, or GitHub, stopped that run. Read the line again in case
    `main` has moved on; if the head's own run is the cancelled one, re-run
    it and wait for it to finish. `failure` means fix
    `main` first; a deploy is never started on a red `main`. Before
    starting, also look for a run already waiting or running on the same
    commit (the workflow's
    [run list](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml)):
    a second run only deploys the same code again and asks the owner for a
    second approval. When giving the owner the steps instead, say whether
    `main` is green, with the `CI` run's link, so the owner does not
    approve a deploy of a commit that is still being checked.
    The workflow now holds this itself: its step "Refuse to deploy until
    CI is green on this commit"
    ([`scripts/ci-green-for-commit.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-green-for-commit.mjs))
    reads the `CI` run of the exact commit being deployed, waits up to 15
    minutes for one that is still going, and stops the deploy when it is
    red, cancelled or cannot be read. The check above is still made first,
    so the owner is not asked to approve a run that will then refuse. The
    step has no override; adding one is the owner's decision. A deploy is
    always started with **Run workflow** on `main`, never with **Re-run
    jobs** on an older deploy run: a re-run keeps that run's old commit and
    its old copy of the workflow, so a run made before 2026-12-25 would
    deploy without this check, and a refused run would be refused again.
- **Create the PR ready for review.** Copilot reviews either state, CI runs
  on either state, and nothing in this repository keys on draft.
- **The PR title is one line, at most about 72 characters, in the shape
  `<area>: <what changed> (#<issue>)`.** Owner instruction 2026-11-04. The
  title is what the squash merge writes as the commit's subject (the body
  is dropped), and it is the name HCP Terraform gives the run that commit
  starts, so a long or multi-line title reaches `git log` and the Terraform
  run list as it is. `CI: one gate check, path-skipped jobs, coverage folded
  in (#1545)` is the shape; a sentence that explains the change belongs in
  the description.
- **Draft is the exception, and it is stated.** If a PR is opened before its
  own checks have been run locally, or it exists to hold a question rather
  than a change, say so in the first line of the description and open it as
  a draft. Otherwise not.
- **The description follows `.github/pull_request_template.md`.** Owner
  instruction 2026-10-08: a body that skips the template's sections makes
  the pull request harder to review. Keep each section —
  Summary, Related issue or decision, Type of change, Scope and impact,
  Verification, Security and data review, Documentation and operations,
  Author checklist — and tick only the boxes that are true. Drop
  "Infrastructure changes only" when no infrastructure changed, as the
  template itself says.
- **Check for a waiting review before reporting a PR as finished, and again
  whenever the session next touches it.** Owner instruction 2026-09-10, after
  a session opened a PR, watched CI go green, reported it done, and stopped —
  while a Copilot review carrying two security findings sat on it unread. CI
  passing is not the end of a PR; the review is. Green checks and an unread
  review look identical from the outside, which is why this is a step rather
  than a habit.

  The verdict and the inline findings live in two different places and a
  session needs both — the review body carries the verdict, and the line
  comments carry what to actually fix. Code scanning's alerts live in a
  third. **The lines below are bash (Git
  Bash), not PowerShell** — the same rule as the top of this file, which
  applies to a session's own commands as much as to the owner's. In a cloud
  session the first two lines are refused, because `gh pr view` uses
  GraphQL (see "GitHub administration is yours"); get the number with
  `gh api "repos/saulpatinojr/HCW-HybridCloudWorks/pulls?head=saulpatinojr:$(git branch --show-current)&state=open" --jq '.[0].number'`
  and the head with `git rev-parse HEAD`. The other lines are REST and
  work, except code scanning's (see its bullet below):

  ```bash
  PR=$(gh pr view --json number -q .number)
  gh pr view "$PR" --json headRefOid -q .headRefOid
  gh api repos/saulpatinojr/HCW-HybridCloudWorks/pulls/"$PR"/reviews --paginate --jq '.[] | select(.user.login=="copilot-pull-request-reviewer[bot]") | "\(.commit_id[0:8]) \(.state) \((.body // "") | split("\n")[0])"'
  gh api repos/saulpatinojr/HCW-HybridCloudWorks/pulls/"$PR"/comments --paginate --jq '.[] | "\(.path):line \(.line // .original_line // "unknown")\n\(.body)\n"'
  gh api "repos/saulpatinojr/HCW-HybridCloudWorks/code-scanning/alerts?ref=refs/heads/main&state=open&per_page=100" --paginate --jq '.[] | "#\(.number) \(.rule.id) \(.rule.severity) \(.most_recent_instance.location.path):\(.most_recent_instance.location.start_line)"'
  ```

  Every detail in those lines is a mistake someone has already made. Stated
  without a count on purpose: this file learned from T-722 that a number
  above a list drifts the moment the list grows, and this very sentence said
  "three" over four bullets until review caught it.

  - **The reviews line prints the commit a review judged**, and the line
    above prints the head, because only a review of the head is the merge
    signal below. A review looks the same whether it read the current code
    or three pushes ago, and the sha is the only thing that says which.
  - **`--paginate`, because `gh api` stops at thirty.** A PR with more
    review comments than that silently returns a prefix, and a section whose
    whole point is finding every outstanding item cannot end at an arbitrary
    cut. The same default truncated a board listing to its first thirty rows
    on 2026-09-10 and made four open issues look absent.
  - **A comment on an outdated line still knows where it was.** `.line` goes
    null once the code beneath a comment has moved, but `.original_line`
    survives, so falling back to it keeps a finding locatable instead of
    printing a shrug. Only a comment with neither is genuinely unplaced.
  - **The bot login differs between the two APIs.** REST spells it
    `copilot-pull-request-reviewer[bot]`; `gh pr view --json reviews` spells
    the same actor `copilot-pull-request-reviewer`, with no suffix; the REST
    timeline (`issues/<n>/timeline`) spells it `Copilot`. A filter written
    for one and run against another matches nothing and reads exactly like
    "no reviews yet".
  - **Code scanning's alerts are read on the pull request before the merge,
    and on `main` after it.** Owner decision 2026-11-24
    ([#1545](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1545)):
    CodeQL runs on pull requests again, as well as on pushes to `main` and
    weekly. On a pull request each of the three `Analyze` jobs looks at the
    changed files first and skips its analysis when none is in its language,
    so a green `Analyze` job is either "analysed" or "skipped"; its log says
    which. A push to `main` follows the same rule since the owner's
    decision of 2026-12-30: a merge analyses only the languages it changed,
    and the Monday run analyses all three in full. It is not a required
    check, so nothing here greys out the merge button. Before merging, read the three `Analyze` jobs of the CodeQL run
    on the head (all green, none failed or cancelled) and code scanning's
    review comments, which arrive with the other line comments in the
    comments line above (author `github-advanced-security[bot]`), and work
    each one like any other thread. To read the alerts list for the pull
    request, the line takes `ref=refs/pull/<n>/merge` in place of
    `ref=refs/heads/main`. After the merge the line is run on `main` as
    written, once the merge's push run has finished (about four
    minutes) with all three `Analyze` jobs green. On a merge a green job
    means "analysed" or "skipped" (the merge changed no file of that
    language); its log says which, and a skipped language keeps the alerts
    its last analysis left. A failed or cancelled analysis uploads nothing,
    so a run that did not succeed is not "no new alerts". (Since 2026-12-30
    a later push no longer cancels the run on `main`: each merged commit has
    a run of its own.) Rerun it before
    reading the list. A later `main` run does not stand in for it, because
    each run looks only at its own push, unless that run's log says it
    analysed the same language. A new alert is the merging session's
    follow-up. The query goes in the URL: `-f state=open` beside `--paginate`
    silently returned nothing for Dependabot alerts on 2026-09-29, while
    three were open. **A cloud session cannot read the list.** The alerts
    and analyses routes answer HTTP 403 "Resource not accessible by
    integration"; a push to `main` gets no `CodeQL` check (the pass/fail
    line on the commit) to read instead; and the CodeQL run saves no
    artifact (a file a run keeps for download), so its results cannot be
    fetched either
    ([#1683](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1683)).
    On a pull request a cloud session can read the `Analyze` jobs (the
    check runs of the head commit) and the review comments, and that is
    its check before the merge. After the merge, in a cloud session, check
    that the three `Analyze` jobs of the CodeQL
    run on the merge commit are green, then put a line in the closing
    summary's "your next steps" that links the
    [code scanning page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/security/code-scanning)
    and gives the merge time, so the owner can spot an alert newer than
    the merge. Do not keep retrying the call. An alert the owner then
    reports is still the merging session's follow-up, or the next
    session's.

  Then work the loop: fix every recommendation, push, reply on each thread
  naming the commit, resolve it, and ask for another review of the new head.
  Repeat until the review of the current head recommends approval, which is
  the merge signal below. A finding judged wrong is answered on its thread
  with the reason rather than silently skipped — disagreeing is allowed,
  ignoring is not.

  **Copilot is one teammate wearing two hats, and `@copilot review` can bring
  back either.** It reviews as `copilot-pull-request-reviewer` and it commits
  as `copilot-swe-agent`, and a request for a review may come back as a
  review, as a fix pushed straight to the branch, or as both. That is the
  service working, not a surprise to be audited.

  Owner instruction 2026-09-10, after a session described two perfectly good
  commits from the agent as "not asked for" and made a small ceremony of
  vetting them:

  - **When the agent fixes the finding, that is the finding closed.** Take it
    as the only thing that was wrong, reply on the thread acknowledging the
    fix and naming its commit, resolve, and treat the change as the precursor
    to a green head. The acknowledgement is that reply and the resolve —
    there is no commit to make for it, since the agent's own push is already
    the change. Once it is posted and the review of that head recommends
    approval, merge. Do not re-derive the fix, re-review it line by line, or
    hold the PR open to prove it was read.
  - **When the fix does not actually close the finding, say so and correct
    it.** Push the correction, explain on the thread what was still open, and
    ask for another review. That is the same loop as any other round.
  - **Disagreement is welcome; suspicion is not.** A finding judged wrong, or
    a fix judged incomplete, gets a reason on the thread and a counter-
    proposal. What it does not get is silence, or a reply that reads as
    guarding the branch against a colleague.

  A plain push also triggers a fresh review on its own, so the comment is
  rarely needed to get one.
- **A Copilot review that recommends approval is the owner's "merge".** Owner
  decision 2026-09-05: Copilot code review has authority to approve PRs in
  this repository, so when its review of the **current head** recommends
  approval, a session merges without waiting for the owner to say so —
  provided every status check the repository ruleset requires is green on
  that head and no review thread is unresolved. Read the verdict, not the
  wording: Copilot's approval line has changed before (in this repository it
  has read `This pull request is ready to be approved.`), so key on a review
  that recommends approval, never on an exact string. A review that
  recommends changes, or any review thread still unresolved on the head, is
  not that: fix, push, and wait for the next review of the new head. Ready
  for review on its own is still not permission to merge.
- **The ruleset requires no approval, but a review that asks for changes
  still blocks.** The ruleset (the
  repository's merge rules for `main`, the `Default` ruleset, id 20680114,
  [settings page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/rules/20680114))
  does not require any approving review. Read from the API on 2026-10-31 with
  `gh api repos/saulpatinojr/HCW-HybridCloudWorks/rulesets/20680114` (the
  ruleset was last changed 2026-10-20 09:05 UTC), its `pull_request` rule has
  `required_approving_review_count: 0` and `require_last_push_approval:
  false`. What it does require is every review conversation resolved
  (`required_review_thread_resolution: true`), the required status checks
  green on the pull request's head (`required_status_checks`), and no deleting or force-pushing `main` (`deletion`,
  `non_fast_forward`); it also dismisses an old approval when new commits are
  pushed, and no one is on its bypass list. GitHub explains each of these
  settings on
  [Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets).

  **The required checks are five**, since the owner applied the ruleset on
  2026-11-04 for
  [#1545](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1545)
  (read back from the API that day, `updated_at` 14:11 UTC): `gate` (the
  last job of `ci.yml`, which waits for every other CI job and fails if any
  failed), `Validate root and documentation policy`, `dependency-review`,
  `fmt, validate, tflint` and `Trivy IaC misconfiguration scan`. The three
  CodeQL `Analyze …` contexts and the ten single CI job names left the list.
  CodeQL runs on pull requests again since the owner's decision of
  2026-11-24, as well as on pushes to `main` and weekly, and its contexts
  stay off the list.
  The payload, the `gh api` line that applied it and the read-back are in the
  [required checks runbook](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/required-checks.md);
  `scripts/ruleset-contexts.test.mjs` holds the list.

  **A branch does not have to be up to date with `main` to merge.** Owner
  decision 2026-12-15: the ruleset's "Require branches to be up to date
  before merging" box (`strict_required_status_checks_policy`) is off,
  because every merge made every other open pull request "behind" and each
  then needed an **Update branch** and a fresh run of its checks. GitHub's
  merge queue would fix the same thing safely, but GitHub offers it only to
  repositories owned by an organization, and this one is owned by a
  personal account. So a session merges on a green head without updating
  it first. It still brings a branch up to date when GitHub reports a merge
  conflict, or when `main` has changed a file the pull request also
  changes, because only then can the two collide. After each merge the
  session checks that the `CI` run on the push to `main` finishes green; a
  red one is the merging session's to fix at once, in a follow-up pull
  request. Since the owner's decision of 2026-12-30 that run covers the jobs
  for what the merge changed, as the pull request's run did, but only when
  the run on the merge before it finished green; otherwise it runs
  everything, so a red `main` stays red on every merge until it is fixed.
  A nightly full run (`ci.yml` on its schedule, 03:47 UTC) runs every job
  on the newest commit of `main`. One red nightly run is reported by the
  workflow health check (an issue, and a Telegram message), and only a
  green full run clears it: the next night's, or **Run workflow** on `main`.
  It is fixed the same way as a red merge, by the first session that sees
  it; the
  [required checks runbook](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/required-checks.md)
  has the steps.

  So no approval is needed, but **a review that asks for changes still blocks
  the merge** until a newer review from the same reviewer replaces it, even
  after every thread is resolved and the commit it judged is long gone; the
  merge API then refuses with `1 review requesting changes by reviewers with
  write access` (HTTP 405). Ask that reviewer for a review of the current
  head. If no newer review will come, the owner dismisses the old one (its
  **⋯** menu, **Dismiss review**); a session gives the owner the link and
  does not dismiss a review to get past it.

  Sessions merge the pull requests they open on the merge signal; never hand
  the owner a merge. **Dependabot's pull requests and security-scanner
  findings are merged by a session too.** Owner decision 2026-12-12, in the
  owner's words: "You have the approval for all dependabot and security
  scanner issues moving forward especially taking them off of draft and
  merging". It widens the decision of 2026-12-01, which covered only
  Dependabot pull requests that fix an open security alert (those listed on
  the repository's
  [Dependabot alerts page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/security/dependabot))
  and left ordinary version bumps to the owner. Now, in the site's
  repository, the four add-on repositories and the four App repositories:
  - A Dependabot pull request, a version bump or a security update, is taken
    off draft by the session (in a cloud session `POST
    repos/{owner}/{repo}/pulls/{n}/ccr/ready_for_review`) and merged once
    every required check is green on its head.
  - A pull request or issue that a security scanner opens (a scanner
    workflow's pull request or its own ticket) is worked and merged or closed
    the same way. An alert itself (on the Dependabot alerts or code scanning
    page) is not merged or closed: it is the reason to act, and it closes on
    its own once the fix it points to is merged.
  - They go one at a time, never past a failed or cancelled check, never with
    an admin bypass, and the session reports each merge to the owner
    afterwards with its link. A check that fails is fixed, or reported with
    its run link; it is not retried until it passes by luck.
  - The owner still dismisses a code scanning alert that is right but
    intended ("A code scanning alert is fixed in code, or dismissed by the
    owner", below); this decision does not let a session dismiss one.

  A session cannot approve its own work
  either: GitHub does not let the author of a pull request approve it, and a
  session authors as the owner's account.

  Making an approval required again (the count above 0) is the owner's
  decision, to be recorded on
  [#1455](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1455),
  and the ruleset change is the owner's to make. A session that finds the
  count above 0 again reads it from the API and updates this bullet.
- **Copilot's review is worked, for at most three rounds; then all green is
  the merge.** Owner instruction 2026-10-08, after Copilot reviews resumed
  on #1034 and #1035. It replaces the 2026-10-03 bullet that turned Copilot
  review off and capped it at two rounds once it returned.

  - **Copilot on the pull request, and code scanning beside it.** Copilot
    (`copilot-pull-request-reviewer`) reviews a PR. Every finding is
    fixed, or answered on its thread with the reason, and the thread
    resolved, as the bullets above and below say. A finding is not optional
    because Copilot is not a required check. Code scanning
    (`github-advanced-security`, posting CodeQL's alerts) reviews pull
    requests too. Owner decision 2026-11-24: CodeQL runs on pull requests
    again, for the languages the pull request touched, as well as on each
    push to `main` and weekly
    ([#1545](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1545),
    trade-off in the required checks runbook; it was off pull requests from
    2026-11-04 until then). An alert a change introduces is posted as a
    review comment on the pull request and is worked there before the
    merge. The run on `main` after the merge is still read, because it
    analyses the merged code on `main` itself, for the languages the merge
    changed (owner decision 2026-12-30; before it, every language), and the
    Monday run analyses every language in full: an alert that appears on
    [code scanning](https://github.com/saulpatinojr/HCW-HybridCloudWorks/security/code-scanning)
    after the merge is fixed by the session that merged, in a follow-up (a
    cloud session cannot look at that page's list, so it hands the owner
    the page instead; see "Code scanning's alerts are read on the pull
    request").
  - **Copilot's first review is waited for, briefly.** Copilot reviews on
    its own when it was asked. If its first review has not arrived when it
    was due, say so on the PR and treat Copilot as unavailable for that PR:
    reviews stopped arriving altogether once before (2026-10-03), and a PR
    does not wait on a reviewer that is not coming. **Copilot is due 15
    minutes after the required checks went green, and is not waited for at
    all when it was never asked.** Owner
    instruction 2026-11-25. GitHub's automatic Copilot review setting asks
    Copilot only when the author has Copilot code review and AI credits
    left, which is not always the case; on 2026-11-25
    five pull requests in a row
    ([#1865](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1865)
    to [#1881](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1881))
    each waited the old full hour for a review that never came. So once the
    checks are green, read the last thing Copilot did on the pull request,
    with this line (bash; `$PR` is the number the first line of the block
    above sets, so nothing is typed in by hand):
    `gh api "repos/saulpatinojr/HCW-HybridCloudWorks/issues/$PR/timeline" --paginate --jq '.[] | select((.event=="review_requested" and .requested_reviewer.login=="Copilot") or (.event=="reviewed" and .user.login=="Copilot")) | "\(.created_at // .submitted_at) \(.event) \((.commit_id // "")[0:8])"' | tail -n 1; [ "${PIPESTATUS[0]}" = 0 ] || echo "the call failed: run it again"`
    It prints one line, the newest of Copilot's requests and reviews:
    - ends in `review_requested`: Copilot has been asked and its review is
      on its way. Wait at most 15 minutes from when the checks went green.
    - ends in `reviewed` and a commit: nothing is pending. If that commit is
      the head, that review is the one to read; if it is not, no review of
      the head is coming.
    - prints nothing: Copilot was never asked, and the PR proceeds at once.
    - prints "the call failed: run it again", or an error from `gh`: that is
      not "nothing". The request to GitHub did not go through (the network,
      the sign-in, a wrong number), so nothing was learned. Run it again;
      never merge on a failed call.

    Once the third round's fixes are pushed this check is not run: the cap
    in the next bullet decides, and every push makes a new request (the
    ruleset has `review_on_push`), so the line would always say "asked".
    **Do not use `pulls/<n>/requested_reviewers` for this.** It lists
    people and teams only
    ([GitHub's page for it](https://docs.github.com/en/rest/pulls/review-requests)
    names no bots): on 2026-11-30 it answered `{"users":[],"teams":[]}` on
    [#1969](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1969)
    and again on
    [#1988](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1988)
    while Copilot had been asked minutes earlier and its review was minutes
    away; #1969's review recommended changes a session would otherwise
    have merged past. The new line was run that day on 16 pull requests: on
    the seven where Copilot was asked, every request was followed by a
    review 2.5 to 8 minutes later, and on the nine where it was not, the
    line printed nothing. In the timeline the bot is spelled a third way,
    `Copilot`. The line is one filter over the whole timeline with
    `tail -n 1`, because `--jq` runs once per page and a "newest of" inside
    it goes wrong past 100 events. It is REST, so it should work from a
    cloud session too; that was not tested from one.
  - **At most three rounds.** A round is one review of a head by Copilot,
    and the fixes pushed in answer to it. Work the loop above for Copilot's
    first three reviews; after the third round's fixes are pushed,
    merge once required checks are green and every thread is replied to and
    resolved. Do not request, or wait for, a fourth review. The cap
    overrides the approval bullet above: before the cap, a review that
    recommends changes still means fix, push and wait for the next review;
    once the third round's fixes are pushed, the final head needs no review
    recommending approval. A review that does arrive on the final head still
    has its findings answered on their threads before the merge. #835 and
    #836 ran three and four Copilot rounds; the owner put a loop at "more
    than 3 turns".
  - **A code scanning alert is fixed in code, or dismissed by the owner.**
    Its thread closes on the next analysis once the code is fixed. An alert
    that is right but intended (a test that makes a file world-readable to
    prove the helper refuses it, alert 398 on #1035) is neither rewritten to
    slip past the query nor dismissed by a session: a session's dismissal is
    refused as a CI bypass. Give the owner the alert's page, under
    `https://github.com/saulpatinojr/HCW-HybridCloudWorks/security/code-scanning/`,
    and the reason to choose (**Used in tests**, **False positive** or
    **Won't fix**); their dismissal closes the thread. What GitHub enforces
    and what this file adds differ here. Neither the `CodeQL` check nor the
    `Analyze …` jobs are required checks since 2026-11-04, so a red one
    does not block the merge button. Since the owner's decision of
    2026-11-24 CodeQL runs on pull requests again, so code scanning posts
    each alert as a review comment once more, and the ruleset's
    conversation resolution blocks on that thread until the alert is fixed
    or dismissed (as alert 398's did on #1035 until the dismissal closed
    it). What this file adds: a red `CodeQL` or `Analyze …` check on a pull
    request is read and worked before the merge even though GitHub would
    allow the merge, and an alert found on `main` after a merge is the
    merging session's to fix in a follow-up pull request, or to hand to the
    owner with its page and the reason to choose.

  The owner put the `copilot_code_review` rule back on the `Default` ruleset
  (20680114) on 2026-11-25; read back from the API that day (`updated_at`
  16:22 UTC), it has `review_on_push: true` and
  `review_draft_pull_requests: true`. GitHub asks Copilot through it only
  when the author has Copilot code review and AI credits, so a missing
  review is expected some days; the 15-minute and never-requested rule
  above covers it.
- **Every review conversation is resolved before the merge, including the
  ones that ask for nothing.** Owner instruction 2026-09-06, after a merge
  was blocked with `A conversation must be resolved before this pull request
  can be merged` on a thread that was a validation note rather than a change
  request. The repository ruleset requires conversation resolution, so an
  open thread of any kind blocks the merge button the same way a failing
  check does. The session that owns the PR resolves each thread once it has
  acted on it: a change request gets the fix pushed and a one-line reply
  naming the commit; a question gets the answer; a validation or
  informational comment gets a reply saying it was read and, if it asked
  for nothing, that nothing changed. Resolve through the API
  (`resolveReviewThread` in GraphQL; in a cloud session the REST route
  `POST repos/saulpatinojr/HCW-HybridCloudWorks/pulls/<n>/ccr/comments/<comment_id>/resolve`,
  with a `comment_id` from that thread's entry in
  `.../pulls/<n>/ccr/review_threads`) after the reply, never before it — an unexplained
  resolution reads as dismissal to the next reviewer. Never resolve a thread
  to get past it: a thread whose ask has not been met stays open and the PR
  waits.

## Several PRs at once, but conflicts are resolved one at a time

Owner instruction 2026-09-10. Working more than one PR in a session is fine
and often faster. What is not fine is carrying two of them into the same
lines at once, because the second conflict is always worse than the first:
it lands on a file that has already been hand-merged, so the resolution has
to be re-derived rather than repeated.

- **Work them in parallel until they touch.** Independent PRs — different
  directories, different files — proceed together with no special handling.
- **The moment two open PRs would edit the same lines, stop one.** Finish the
  first through to merge, then fix the conflict on the next, then the next.
  One at a time, in a decided order, rather than all of them at once against
  a base that keeps moving.
- **A changelog entry is a file of its own, so the changelog is no longer
  where this happens.** Until 2026-12-30 nearly every pull request typed its
  entry into `CHANGELOG.md` at the top of the same section, so two that
  were open together collided there even when they shared no code; on the
  day this changed, more than twenty pull requests merged, and the session
  working them reported that almost every merge put the other open ones
  into conflict on that one file. Now each pull request adds its
  entry as a new file,
  `changelog.d/<slug>.<section>.md`, for example
  `changelog.d/fix-login-redirect.fixed.md`: the slug is a few words in
  lower-case letters, digits and hyphens that no other open pull request
  would pick (the branch name or the issue number in front helps), the
  section is one of `added`, `changed`, `deprecated`, `removed`,
  `fixed` and `security`, and the text is the entry exactly as it reads
  in `CHANGELOG.md` (one bullet, its first sentence in bold, later lines
  starting with two spaces). The steps are in the folder's
  [README](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/changelog.d/README.md).
  Check a file with `node scripts/changelog-gather.mjs --check` (the same
  line in PowerShell and bash). Three things follow:
  - **Do not type an entry into `CHANGELOG.md`.** The required check
    "Validate root and documentation policy" refuses it, and its message
    says to add the file instead. Correcting an entry that is already
    there (a typo, a link, a redaction) is still an ordinary edit.
  - **Gathering is one command, in a pull request of its own.**
    `node scripts/changelog-gather.mjs --gather`, run on a new branch from
    an up-to-date `main`, moves every waiting entry to the top of its
    section in `CHANGELOG.md` and deletes the entry files. Commit exactly
    what it changed and nothing else; the check recognises a gather by
    doing it again and comparing. Never run it inside a feature pull
    request. Nothing breaks while entries wait, so there is no deadline: a
    session gathers when asked, or when it sees the folder has grown past
    about fifty files. (When and by whom is a session's proposal of
    2026-12-30, not an owner instruction; a scheduled job that opens the
    gather pull request was left for the owner to decide.)
    A gather pull request needs no entry file of its own.
  - **A pull request written before this still edits `CHANGELOG.md`.**
    These five lines move its entry into a file and bring the branch up to
    date. They are bash (Git Bash), not PowerShell, run from the
    repository's top folder with the pull request's branch checked out and
    nothing uncommitted. Only the first line is yours to set: the slug and
    the section (the values shown are an example).

    ```bash
    SLUG=2436-cert-pass-fail; SECTION=added
    git fetch origin && git diff "$(git merge-base origin/main HEAD)" HEAD -- CHANGELOG.md | grep '^+[^+]' | cut -c2- > "changelog.d/$SLUG.$SECTION.md"
    git merge origin/main || true
    git checkout origin/main -- CHANGELOG.md
    ! grep -rnE '^(<{7}|={7}|>{7})( |$)' CHANGELOG.md changelog.d && node scripts/changelog-gather.mjs --check && git add CHANGELOG.md changelog.d && git commit -m "Changelog: move the entry into its own file" && node scripts/changelog-gather.mjs --check --base origin/main && git push
    ```

    Line 2 writes the lines the branch added to `CHANGELOG.md` into the
    new file. Line 3 merges `main`; it is expected to stop on
    `CHANGELOG.md`, and line 4 settles that by taking `main`'s copy,
    which also takes the typed entry out. Line 5 checks, commits, checks
    the whole branch against `main` and pushes. It worked when both
    checks print `OK:` and the number of entries waiting, and the push
    goes through. If something else happens:
    - **The merge stopped on another file as well** (line 5 then says
      there are unmerged files): fix that file, `git add` it, and run
      line 5 again.
    - **The check says "starts a second entry":** the branch added more
      than one entry. Split the file into one file for each entry, each
      named for its own section, and run line 5 again.
    - **The check says the file is empty:** the branch added no line to
      `CHANGELOG.md`. Delete the file; if the change needs an entry,
      write one.
    - **The branch also corrected older lines of `CHANGELOG.md`:** line 4
      drops those corrections. Make them again afterwards as an ordinary
      edit.
    The steps were run on 2026-12-30 against a throwaway repository with a
    real conflict in `CHANGELOG.md`.
  The general rule above is unchanged: two pull requests that would edit the
  same lines of any other file still go one at a time.
- **Rebases follow the same rule: complete one, then rebase the next onto
  it.** Rebasing every open branch onto a new `main` at once means resolving
  the same upstream change several times over, once per branch, with no way
  to reuse the answer. Land one, rebase the next onto the result, land it,
  and continue. A branch waiting its turn is cheaper than a branch rebased
  twice.
