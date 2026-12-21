# About Hybrid Cloud Works

I kept answering the same architecture questions by hand: how would this estate move, is this network laid out the
way we said it was, does what we built still match what we decided. So I built the tools that answer them, and a
website where anyone can try them, learn the platforms behind them and see how it all works.

Hybrid Cloud Works is that platform. It has three kinds of thing in it, and this documentation site follows the same
split.

## What Hybrid Cloud Works is made of

| Part | What it is | Where it is documented |
| --- | --- | --- |
| **The website** | [hybridcloudworks.com](https://hybridcloudworks.com): platform hubs, the certification index, planning tools such as the Landing Zone Builder, hands-on labs and four assessment tools under `/tools/` | The engineering record in the **Hybrid Cloud Works** part of this site, starting with [How HybridCloudWorks is built](architecture/how-it-is-built.md) |
| **The add-ons** | Small lab editions of the four tools, each a hardened container on the website's lab host that the site shows in a frame. A visitor uploads an export and gets a result back, with no cloud connection | [Add-ons](#the-add-ons-and-the-apps), in the same part |
| **The Apps** | The four full applications the add-ons come from. Each one holds the engine and the edition that works on a real, signed-in estate | The **Apps** part of this site, one section per App |

The source of all of it is public on GitHub: the website in
[HCW-HybridCloudWorks](https://github.com/saulpatinojr/HCW-HybridCloudWorks), and each tool in an App repository and
an AddOn repository of its own.

## The add-ons and the Apps

Each tool exists twice. The **App** is the full product. The **add-on** is its lab edition: the same engine, cut down
to an upload-only application that cannot reach a cloud even if someone asks it to. The engine is written and
released in the App, and the add-on installs that exact release, pinned by its address and a checksum, so the lab
always runs code the App has released. Changes never flow the other way.

```mermaid
flowchart LR
  visitor([A visitor]) --> site[hybridcloudworks.com]
  site -- "shows in a frame at /tools/..." --> addon[Add-on on the lab host<br/>upload only, no cloud connection]
  subgraph app [The App]
    engine[Engine and rules]
    full[Full edition<br/>signed in to your own estate]
    engine --> full
  end
  engine -- "each release, pinned by checksum" --> addon
  full --> estate[(Your own cloud estate)]
```

| Tool | What it answers | Lab edition on the website | Full App |
| --- | --- | --- | --- |
| Cloud Assessor | Where cost practice and Zero Trust fall short, criterion by criterion | [Cloud Assessor add-on](addons/cloud-assessor/index.md), at [`/tools/cloud-assessment`](https://hybridcloudworks.com/tools/cloud-assessment) | [Cloud Assessor App](apps/cloud-assessor/index.md) |
| Cloud Crawler | Whether what is built still matches the architecture decisions | [Cloud Crawler add-on](addons/cloud-crawler/index.md), at [`/tools/cloud-crawler`](https://hybridcloudworks.com/tools/cloud-crawler) | [Cloud Crawler App](apps/cloud-crawler/index.md) |
| MigrateOrchestrator | How each Azure resource can move, with the evidence and the steps | [MigrateOrchestrator add-on](addons/migrate-orchestrator/index.md), at [`/tools/migration`](https://hybridcloudworks.com/tools/migration) | [MigrateOrchestrator App](apps/migrate-orchestrator/index.md) |
| NetworkEyes | How a network is laid out, and what in it breaks security, resilience or cost rules | [NetworkEyes add-on](addons/networkeyes/index.md), at [`/tools/network-assessment`](https://hybridcloudworks.com/tools/network-assessment) | [NetworkEyes App](apps/networkeyes/index.md) |

Every lab edition holds an upload in memory only, shows it only to the browser that sent it and deletes it after two
hours. None of them is for production, and every result says so.

## Where to go next

- **Try a tool**: open one of the four `/tools/` links above with the built-in sample, or with an export of your own.
- **Run the full product**: start at the App's section in the **Apps** tab. Each App section has a **Lab edition**
  page that leads back to its add-on.
- **See how the website is built**: [How HybridCloudWorks is built](architecture/how-it-is-built.md), then the
  [architecture decision records](decisions/index.md).
- **See the rules every add-on follows**: the [AddOn integration standard](standards/addon-integration-standard.md).
