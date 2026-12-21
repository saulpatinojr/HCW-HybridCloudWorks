import {
  Plugin,
  PluginSettingTab,
  Setting,
  Modal,
  Notice,
  requestUrl,
} from "obsidian";
import { SyncEngine } from "./engine.js";
import { vaultFiles } from "./vault-files.js";
import { decodeNote, encodeNote } from "./note-format.js";
import { brainApi } from "./brain-api.js";
import { createAuth } from "./auth.js";
import { createMsalNetworkClient } from "./auth-network.js";
import { describeError, failureText } from "./errors.js";
import {
  ROOT,
  candidateFolders,
  enrollCandidates,
  folderLabel,
  folderState,
  isUnder,
  selectionSummary,
  setFolder,
} from "./bulk-select.js";
import { join } from "node:path";

const DEFAULTS = {
  baseUrl: "https://api-azure.hybridcloudworks.com/api",
  tenantId: "",
  clientId: "",
  audience: "",
};
const API_HOSTS = ["api-azure.hybridcloudworks.com", "hybridcloudworks.com"];
const allowedBase = (raw) => {
  const url = new URL(raw);
  // No query, #fragment, user name or password.
  const plain = ![url.search, url.hash, url.username, url.password].some(
    Boolean,
  );
  if (
    url.protocol !== "https:" ||
    !API_HOSTS.includes(url.hostname) ||
    url.pathname.replace(/\/$/, "") !== "/api" ||
    !plain
  )
    throw new Error("Use the HCW HTTPS API address.");
  return url.origin + "/api";
};
class CodeModal extends Modal {
  constructor(app, code) {
    super(app);
    this.code = code;
  }
  onOpen() {
    this.contentEl.createEl("h2", { text: "Sign in to HCW Second Brain" });
    this.contentEl.createEl("p", {
      text: "Use your HCW owner account in the browser. Keep this code private.",
    });
    this.contentEl.createEl("a", {
      text: this.code.verificationUri,
      attr: {
        href: this.code.verificationUri,
        target: "_blank",
        rel: "noopener noreferrer",
      },
    });
    this.contentEl.createEl("p", {
      text: this.code.userCode,
      cls: "setting-item-name",
    });
  }
  onClose() {
    this.contentEl.empty();
  }
}
// "Choose existing notes": pick notes one by one or a whole folder at a
// time, see the exact count, confirm, then see what happened to each note.
// Folder toggles only tick note toggles; the selection is one set of paths,
// enrolled through the same SyncEngine.enroll and push as a single note.
// Nothing here runs unless the owner presses the buttons.
class EnrollModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.selected = new Set();
    this.busy = false;
  }
  onOpen() {
    this.candidates = enrollCandidates(
      this.plugin.app.vault.getMarkdownFiles().map((f) => f.path),
      this.plugin.state.entries,
    );
    this.showPicker();
  }
  showPicker() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Choose notes to connect" });
    contentEl.createEl("p", {
      text: "Only selected Markdown notes are enrolled. A folder toggle selects every note in that folder and its subfolders that is not enrolled yet; you confirm the folders and the count before anything is enrolled. HCW notes download into HCW/Notes. New site references go to Reference/<Source>/<month>; ones already downloaded stay where they are. Unselected files are left alone.",
    });
    if (!this.candidates.length) {
      contentEl.createEl("p", {
        text: "Every Markdown note outside HCW/ is already enrolled.",
      });
      return;
    }
    const count = contentEl.createEl("p", { cls: "setting-item-name" });
    // Each row redraws itself from the one selection, so folder rows and
    // note rows always agree, and a half-picked folder says so.
    const rows = [];
    let redrawing = false;
    const redraw = () => {
      redrawing = true;
      for (const row of rows) row();
      redrawing = false;
      const { total, folders } = selectionSummary(
        this.selected,
        this.candidates,
      );
      count.setText(
        `Selected: ${total} of ${this.candidates.length} notes, in ${folders.length} folder(s).`,
      );
      next.setDisabled(total === 0);
    };
    contentEl.createEl("h3", { text: "Folders" });
    const folderList = contentEl.createDiv();
    folderList.style.maxHeight = "200px";
    folderList.style.overflowY = "auto";
    for (const { folder, count: inside } of candidateFolders(this.candidates)) {
      const setting = new Setting(folderList).setName(
        folder === ROOT ? "All notes not yet enrolled" : `${folder}/`,
      );
      setting.addToggle((t) => {
        t.onChange((on) => {
          if (redrawing) return;
          setFolder(this.selected, this.candidates, folder, on);
          redraw();
        });
        rows.push(() => {
          const state = folderState(this.selected, this.candidates, folder);
          t.setValue(state === "all");
          const picked = this.candidates.filter(
            (p) => isUnder(p, folder) && this.selected.has(p),
          ).length;
          setting.setDesc(
            state === "some"
              ? `Partly selected: ${picked} of ${inside} notes`
              : `${state === "all" ? inside : 0} of ${inside} notes selected`,
          );
        });
      });
    }
    contentEl.createEl("h3", { text: "Notes" });
    const list = contentEl.createDiv();
    list.style.maxHeight = "260px";
    list.style.overflowY = "auto";
    const preview = contentEl.createEl("pre");
    preview.style.maxHeight = "180px";
    preview.style.overflow = "auto";
    preview.style.whiteSpace = "pre-wrap";
    for (const path of this.candidates)
      new Setting(list)
        .setName(path)
        .addToggle((t) => {
          t.onChange((on) => {
            if (redrawing) return;
            if (on) this.selected.add(path);
            else this.selected.delete(path);
            redraw();
          });
          rows.push(() => t.setValue(this.selected.has(path)));
        })
        .addButton((b) =>
          b.setButtonText("Preview").onClick(async () => {
            const file = this.plugin.app.vault.getAbstractFileByPath(path);
            if (file)
              preview.setText(
                (await this.plugin.app.vault.read(file)).slice(0, 4000),
              );
          }),
        );
    let next;
    new Setting(contentEl).addButton((b) => {
      next = b;
      b.setButtonText("Review selection")
        .setCta()
        .onClick(() => this.showConfirm());
    });
    redraw();
  }
  showConfirm() {
    const { total, folders } = selectionSummary(this.selected, this.candidates);
    if (!total) return this.showPicker();
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: `Enroll ${total} note(s)?` });
    contentEl.createEl("p", {
      text: `These ${total} notes will be connected to HCW Second Brain and sent to the site. Notes already enrolled are not touched. Nothing else in the vault changes.`,
    });
    const table = contentEl.createEl("ul");
    table.style.maxHeight = "260px";
    table.style.overflowY = "auto";
    for (const g of folders)
      table.createEl("li", {
        text: `${folderLabel(g.folder)}: ${g.selected} of ${g.offered} note(s)`,
      });
    contentEl.createEl("p", {
      text: `Total: ${total} note(s) in ${folders.length} folder(s).`,
      cls: "setting-item-name",
    });
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText("Back").onClick(() => {
          if (!this.busy) this.showPicker();
        }),
      )
      .addButton((b) =>
        b
          .setButtonText(`Enroll ${total} note(s)`)
          .setCta()
          .onClick(async () => {
            // One press, one run: the button stays off while it works.
            if (this.busy) return;
            this.busy = true;
            b.setDisabled(true);
            b.setButtonText("Enrolling…");
            try {
              await this.run();
            } finally {
              this.busy = false;
            }
          }),
      );
  }
  async run() {
    // Only this session's picks, and only ones that are still candidates.
    const picked = this.candidates.filter((p) => this.selected.has(p));
    let enrolled, sent;
    try {
      await this.plugin.connect();
      enrolled = await this.plugin.engine.enroll(picked);
      sent = await this.plugin.engine.sendEnrolled(
        enrolled.enrolled.map((e) => e.id),
      );
    } catch (error) {
      console.error(
        "HCW Second Brain: enrollment paused.",
        describeError(error),
      );
      new Notice(
        "Enrollment paused. Check settings, sign in, and retry. Original notes are retained.",
      );
      if (!enrolled) return this.showConfirm();
      sent = {
        sent: [],
        failed: [],
        waiting: enrolled.enrolled.map((e) => e.path),
      };
    }
    this.showResult(enrolled, sent);
    // Pull the site's changes and send anything still waiting.
    await this.plugin.sync(true);
  }
  showResult(enrolled, sent) {
    const { contentEl } = this;
    contentEl.empty();
    const failed = [...enrolled.failed, ...sent.failed];
    const done = enrolled.enrolled.length - sent.failed.length;
    contentEl.createEl("h2", { text: "Enrollment finished" });
    const summary = contentEl.createEl("ul");
    summary.createEl("li", {
      text: `Enrolled: ${done} (${sent.sent.length} on the site now, ${sent.waiting.length} waiting for the next sync)`,
    });
    summary.createEl("li", { text: `Skipped: ${enrolled.skipped.length}` });
    summary.createEl("li", { text: `Failed: ${failed.length}` });
    if (enrolled.skipped.length) {
      contentEl.createEl("h3", { text: "Skipped" });
      const list = contentEl.createEl("ul");
      for (const s of enrolled.skipped)
        list.createEl("li", { text: `${s.path}: ${s.reason}` });
    }
    if (failed.length) {
      contentEl.createEl("h3", {
        text: "Failed (not enrolled; the original notes are unchanged)",
      });
      const list = contentEl.createEl("ul");
      list.style.maxHeight = "200px";
      list.style.overflowY = "auto";
      for (const f of failed)
        list.createEl("li", { text: `${f.path}: ${f.reason}` });
    }
    new Setting(contentEl).addButton((b) =>
      b.setButtonText("Close").onClick(() => this.close()),
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}
class HCWSettings extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "HCW Second Brain" });
    containerEl.createEl("p", {
      text: "Copy the connection values from HCW admin → Second Brain → Home. Login protects hosted data; local notes follow this computer’s and OneDrive’s permissions. Tokens are encrypted in Windows local application storage, outside this vault.",
    });
    for (const [key, label] of [
      ["baseUrl", "HCW API address"],
      ["tenantId", "Tenant ID"],
      ["clientId", "Desktop client ID"],
      ["audience", "API audience"],
    ])
      new Setting(containerEl).setName(label).addText((t) =>
        t.setValue(this.plugin.settings[key]).onChange(async (value) => {
          this.plugin.settings[key] = value.trim();
          this.plugin.engine = null;
          this.plugin.auth = null;
          await this.plugin.persist();
        }),
      );
    new Setting(containerEl)
      .setName("Owner sign-in")
      .addButton((b) =>
        b.setButtonText("Sign in").onClick(async () => {
          try {
            await this.plugin.connect();
            await this.plugin.auth.token(true);
            await this.plugin.persist();
            new Notice("Signed in. Choose notes or run Sync now.");
          } catch (error) {
            // Show and log the step and Microsoft's reason. describeError
            // hides tokens and device codes; the raw error is not logged.
            console.error(
              "HCW Second Brain: sign-in failed.",
              describeError(error),
            );
            new Notice(`Sign-in failed. ${failureText(error)}`, 20000);
          }
        }),
      )
      .addButton((b) =>
        b.setButtonText("Sign out").onClick(async () => {
          if (this.plugin.auth) await this.plugin.auth.signOut();
          await this.plugin.persist();
          this.plugin.report("Signed out. Local notes are retained.");
        }),
      );
    new Setting(containerEl)
      .setName("Enrollment preview")
      .addButton((b) =>
        b
          .setButtonText("Choose existing notes")
          .onClick(() => new EnrollModal(this.plugin).open()),
      );
    new Setting(containerEl)
      .setName("Synchronization")
      .addButton((b) =>
        b.setButtonText("Sync now").onClick(() => this.plugin.sync(true)),
      );
    const pending = Object.values(this.plugin.state.entries || {}).filter(
      (e) => e.pending || !e.version,
    ).length;
    containerEl.createEl("p", {
      text: `Last successful sync: ${this.plugin.state.lastSuccessfulSync || "Never"}. Pending operations: ${pending}. ${this.plugin.state.lastError || ""}`,
    });
  }
}

export default class HCWSecondBrainPlugin extends Plugin {
  async onload() {
    const data = await this.loadData();
    this.settings = { ...DEFAULTS, ...data?.settings };
    this.state = data?.state || { entries: {}, references: {}, cursor: 0 };
    this.state.entries ||= {};
    this.state.references ||= {};
    this.status = this.addStatusBarItem();
    this.report("HCW Second Brain: ready");
    this.addSettingTab(new HCWSettings(this));
    this.addCommand({
      id: "sync-now",
      name: "Sync now",
      callback: () => this.sync(true),
    });
    this.addCommand({
      id: "choose-notes",
      name: "Choose notes to connect",
      callback: () => new EnrollModal(this).open(),
    });
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        for (const entry of [
          ...Object.values(this.state.entries),
          ...Object.values(this.state.references),
        ]) {
          if (entry.path === oldPath) entry.path = file.path;
          else if (entry.path.startsWith(`${oldPath}/`))
            entry.path = file.path + entry.path.slice(oldPath.length);
        }
        this.persist();
      }),
    );
    // Polling hashes handles writes by Obsidian, OneDrive, or another editor.
    // One in-flight engine cycle; no token/secret or private prose in logs.
    this.registerInterval(window.setInterval(() => this.sync(false), 30000));
  }
  persist() {
    // Serialize snapshots so a delayed earlier save cannot roll back a cursor.
    const snapshot = JSON.parse(
      JSON.stringify({ settings: this.settings, state: this.state }),
    );
    this.persistence = (this.persistence || Promise.resolve())
      .catch(() => {})
      .then(() => this.saveData(snapshot));
    return this.persistence;
  }
  report(text) {
    this.status?.setText(`HCW · ${text}`);
  }
  async connect() {
    if (this.engine) return;
    const baseUrl = allowedBase(this.settings.baseUrl);
    this.auth ||= await createAuth(
      this.settings,
      (code) => {
        const modal = new CodeModal(this.app, code);
        modal.open();
        return () => modal.close();
      },
      {
        networkClient: createMsalNetworkClient(requestUrl),
        helperPath: join(
          this.app.vault.adapter.getBasePath(),
          this.manifest.dir,
          "dpapi.ps1",
        ),
      },
    );
    this.engine = new SyncEngine({
      files: {
        ...vaultFiles(this.app.vault),
        decode: (raw, path) =>
          decodeNote(raw, path, (target) => this.linkedEntry(target, path)),
        encode: encodeNote,
      },
      api: brainApi(baseUrl, () => this.auth.token()),
      state: this.state,
      persist: () => this.persist(),
      report: (message) => this.report(message),
    });
  }
  // The [id, entry] of the enrolled note a [[link]] in `path` points at.
  linkedEntry(target, path) {
    const file = this.app.metadataCache.getFirstLinkpathDest(target, path);
    return (
      file &&
      Object.entries(this.state.entries).find(([, e]) => e.path === file.path)
    );
  }
  async sync(manual) {
    if (!manual && !this.settings.accountId) return;
    try {
      await this.connect();
      const withReferences =
        manual ||
        !this.lastReferenceSync ||
        Date.now() - this.lastReferenceSync > 300000;
      await this.engine.run({ references: withReferences });
      if (withReferences) this.lastReferenceSync = Date.now();
    } catch {
      if (manual)
        new Notice(
          this.state.lastError ||
            "Sync paused. Check settings and owner sign-in. Local notes are retained.",
        );
    }
  }
}
