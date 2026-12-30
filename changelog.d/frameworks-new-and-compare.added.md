- **Frameworks: a page of the three clouds' pillars, a New framework button, and a framework that says how it is organised.**
  Three things, all for the Frameworks area.
  - **A new public page, `/frameworks`,** lists the pillars of the AWS, Azure and Google Cloud well-architected frameworks side
    by side. Every name, link and date on it comes from one file (`frontend/src/config/wellArchitectedPillars.js`), which now
    records for each vendor the page its pillars were read from and the day that page was checked (2026-12-30, each vendor's
    own documentation opened that day; the FinOps Framework's four domains were checked and dated the same way, and are not
    on this page). A vendor's set with no recorded source is not shown, and with none to show the page is not built. The page
    gives no score, no ranking and no opinion, and does not line one vendor's pillars up with another's. The framework card
    on the AWS, Azure and Google Cloud hub pages now opens it. The AWS pillar names changed with it, to the capitals AWS's
    page uses today ("Operational excellence", "Performance efficiency", "Cost optimization"); they also show on AWS design
    assessments.
  - **New framework.** The admin Frameworks page has a **New framework** button. It asks for a title, a provider and, if
    wanted, a structure, creates a draft through the usual create route and opens it on the board. No provider is chosen for
    the owner: the board used to start every framework on AWS and offer four providers. It now offers every provider that has
    a Frameworks page (VMware is the fifth), from the one provider list, and a save sends no provider until one is chosen.
    The button is disabled while its request is out. If an answer is lost and the owner tries again, the server's duplicate
    check finds the first draft and the box offers to open it, for a title of eight letters or more; a shorter title
    ("TOGAF") is not compared by that check, so a second try with one makes a second draft.
  - **Structure.** A framework may say how it is organised (`structure`: pillars, lifecycle, domains, layers, perspectives or
    maturity). It is optional, a save and a create both refuse any other value, the public page names its parts tab by it, and
    a framework without one reads as before. No `parts` or `maturity` field was added: the parts and the sourced scores from
    #2530 already store those. Links from a framework to designs and labs (`relations`) are separate work.
  - **Nothing made up on the public framework pages.** Removed from a framework's own page: the "Framework Overview" heading
    with its "What It Covers" and "Target Audience" cards (eight bullets, the same for every framework), shown when a
    framework had no overview, which now shows its summary alone; "Framework pillars are coming soon." and "# An
    infrastructure-as-code example is coming soon.", whose tabs are now left out when the framework has no parts, or no
    command and no code; and two buttons that did nothing, **View IaC Example** and **Assessment Checklist**. Removed from the
    framework explorer: a "Problem Statement" part it made up for a framework with none, and four filler sentences for an
    empty summary, detail or recommendation. The board used to store the text `# IaC example` as every framework's code; it
    is now read as no code and cleared by the next save.
  The website parts work against the server that is live today. The server's check of `structure`, and the public page's
  tab name, are live only after the next server deploy; until then the tab is called "Pillars".
