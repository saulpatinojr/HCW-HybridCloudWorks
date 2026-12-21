// "Choose existing notes": pick notes one by one or a whole folder at a
// time, see the exact count, confirm, then see what happened to each note
// (#2267). Folder toggles only tick note toggles; the selection is one set
// of paths, enrolled through the same SyncEngine.enroll and push as a single
// note. Nothing here runs unless the owner presses the buttons.
import { Modal, Notice, Setting } from "obsidian";
import { describeError } from "./errors.js";
import {
  ROOT,
  candidateFolders,
  enrollCandidates,
  folderLabel,
  folderRow,
  selectedPerFolder,
  selectionSummary,
  setFolder,
} from "./bulk-select.js";

const INTRO =
  "Only selected Markdown notes are enrolled. A folder toggle selects every note in that folder and its subfolders that is not enrolled yet; you confirm the folders and the count before anything is enrolled. HCW notes download into HCW/Notes. New site references go to Reference/<Source>/<month>; ones already downloaded stay where they are and are not offered here. Unselected files are left alone.";

// A list box that scrolls once it holds more than fits.
function scrollBox(parent, maxHeight, tag = "div") {
  const box = parent.createEl(tag);
  box.style.maxHeight = maxHeight;
  box.style.overflowY = "auto";
  return box;
}

export class EnrollModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    // Kept across the picker, the confirmation and Back.
    this.selected = new Set();
    this.busy = false;
  }
  onOpen() {
    this.candidates = enrollCandidates(
      this.plugin.app.vault.getMarkdownFiles().map((f) => f.path),
      this.plugin.state.entries,
      this.plugin.state.references,
    );
    this.showPicker();
  }
  onClose() {
    this.contentEl.empty();
  }
  showPicker() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Choose notes to connect" });
    contentEl.createEl("p", { text: INTRO });
    if (!this.candidates.length) {
      contentEl.createEl("p", {
        text: "Every Markdown note outside HCW/ is already enrolled.",
      });
      return;
    }
    const count = contentEl.createEl("p", { cls: "setting-item-name" });
    // Every row redraws itself from the one selection, so folder rows and
    // note rows always agree, and a half-picked folder says so. Obsidian's
    // setValue can fire onChange, so changes made while redrawing are ignored.
    this.rows = [];
    this.redrawing = false;
    contentEl.createEl("h3", { text: "Folders" });
    this.addFolderRows(scrollBox(contentEl, "200px"));
    contentEl.createEl("h3", { text: "Notes" });
    const list = scrollBox(contentEl, "260px");
    const preview = contentEl.createEl("pre");
    preview.style.maxHeight = "180px";
    preview.style.overflow = "auto";
    preview.style.whiteSpace = "pre-wrap";
    this.addNoteRows(list, preview);
    let next;
    new Setting(contentEl).addButton((b) => {
      next = b;
      b.setButtonText("Review selection")
        .setCta()
        .onClick(() => this.showConfirm());
    });
    this.redraw = () => {
      this.redrawing = true;
      const perFolder = selectedPerFolder(this.selected, this.candidates);
      for (const row of this.rows) row(perFolder);
      this.redrawing = false;
      const { total, folders } = selectionSummary(
        this.selected,
        this.candidates,
      );
      count.setText(
        `Selected: ${total} of ${this.candidates.length} notes, in ${folders.length} folder(s).`,
      );
      next.setDisabled(total === 0);
    };
    this.redraw();
  }
  addFolderRows(box) {
    for (const { folder, count } of candidateFolders(this.candidates)) {
      const setting = new Setting(box).setName(
        folder === ROOT ? "All notes not yet enrolled" : `${folder}/`,
      );
      setting.addToggle((t) => {
        t.onChange((on) => {
          if (this.redrawing) return;
          setFolder(this.selected, this.candidates, folder, on);
          this.redraw();
        });
        this.rows.push((perFolder) => {
          const row = folderRow(count, perFolder.get(folder) || 0);
          t.setValue(row.on);
          setting.setDesc(row.text);
        });
      });
    }
  }
  addNoteRows(list, preview) {
    for (const path of this.candidates)
      new Setting(list)
        .setName(path)
        .addToggle((t) => {
          t.onChange((on) => {
            if (this.redrawing) return;
            if (on) this.selected.add(path);
            else this.selected.delete(path);
            this.redraw();
          });
          this.rows.push(() => t.setValue(this.selected.has(path)));
        })
        .addButton((b) =>
          b.setButtonText("Preview").onClick(() => this.preview(path, preview)),
        );
  }
  async preview(path, preview) {
    const file = this.plugin.app.vault.getAbstractFileByPath(path);
    if (file)
      preview.setText((await this.plugin.app.vault.read(file)).slice(0, 4000));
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
    const table = scrollBox(contentEl, "260px", "ul");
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
          .onClick(() => this.confirm(b)),
      );
  }
  // One press, one run: the button stays off while it works.
  async confirm(button) {
    if (this.busy) return;
    this.busy = true;
    button.setDisabled(true);
    button.setButtonText("Enrolling…");
    try {
      await this.run();
    } finally {
      this.busy = false;
    }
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
    this.pathList("Skipped", enrolled.skipped);
    this.pathList(
      "Failed (not enrolled; the original notes are unchanged)",
      failed,
    );
    new Setting(contentEl).addButton((b) =>
      b.setButtonText("Close").onClick(() => this.close()),
    );
  }
  // A heading and one line per note: its path and why.
  pathList(heading, items) {
    if (!items.length) return;
    this.contentEl.createEl("h3", { text: heading });
    const list = scrollBox(this.contentEl, "200px", "ul");
    for (const item of items)
      list.createEl("li", { text: `${item.path}: ${item.reason}` });
  }
}
