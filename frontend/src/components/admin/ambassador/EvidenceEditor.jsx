/**
 * Add or edit one evidence item by hand (ADR 0033 §4): what happened, when,
 * where it can be seen, which programs it counts for, its reach, and whether
 * it has been verified. Imported items are edited here too; their snapshot
 * (what the source said at import) is shown but not editable.
 *
 * A row filed from a record on another Page is a link to that record
 * (linkedRecord.js). The record's facts (title, date, link, technology,
 * description) are read from it each time, so their boxes are read-only
 * here and say where to change them. A server from before that sends no
 * such block, and the boxes then work as they always did.
 *
 * A document added under Files is read, and what the reading finds is put in
 * the boxes that are still empty (evidenceScan.js); nothing is saved until
 * Add or Save is pressed. Once a document has been read, the boxes a reading
 * can fill that are still empty are marked "Still needed".
 */
import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import FileShelf from './FileShelf';
import { fileKey, withFiles } from './applicationFiles';
import useFileShelf from './useFileShelf';
import useDocumentScan from '@/components/admin/shared/vault-files/useDocumentScan';
import { refKey } from '@/components/admin/shared/vault-files/vaultFiles';
import { fillEvidence } from './evidenceScan';
import { EVIDENCE_SOURCES, sourceLabel } from './ambassadorModel';
import { Field, LinkList, SelectField, TextAreaField, TextField } from './Parts';
import RequirementField from './RequirementField';
import { RecordEvidence, RecordNotice } from './FromRecord';
import { linkedRecord, withoutRecordFields } from './linkedRecord';
import {
  formRequirementId,
  requirementChange,
  requirementError,
  requirementState,
} from './evidenceRequirement';

const isHttpUrl = (value) => /^https?:\/\/\S+$/i.test(String(value || '').trim());

/** The reach numbers as the form holds them: each as typed, or empty when unset. */
const metricsForm = (metrics) => ({
  reach: metrics?.reach ?? '',
  attendees: metrics?.attendees ?? '',
  views: metrics?.views ?? '',
  credits: metrics?.credits ?? '',
});

const isStored = (file) => Boolean(file.vault || file.path);

export function evidenceForm(item) {
  const e = item || {};
  return {
    title: e.title || '',
    description: e.description || '',
    date: e.date || '',
    sourceModule: e.sourceModule || 'manual',
    url: e.url || '',
    technology: (e.technology || []).join(', '),
    tags: (e.tags || []).join(', '),
    programIds: e.programIds || [],
    requirementId: formRequirementId(e),
    verificationStatus: e.verificationStatus || 'unverified',
    metrics: metricsForm(e.metrics),
    // A file kept in storage (the Doc Vault, or an older private upload) goes
    // through a save as it is; only a plain link is a row that can be typed in.
    files: (e.files || []).filter(isStored),
    links: (e.files || [])
      .filter((f) => !isStored(f))
      .map((f) => ({ label: f.name || '', url: f.url || '' })),
    notes: e.notes || '',
  };
}

/**
 * @param {object} form
 * @param {object} [requirement] which case the form is in for "Counts toward"
 *   (evidenceRequirement.js `requirementState`); left out, no requirement is asked for
 */
export function validateEvidenceForm(form, requirement) {
  const errors = {};
  const needsRequirement = requirementError(form, requirement);
  if (needsRequirement) errors.requirementId = needsRequirement;
  if (!form.title.trim()) errors.title = 'Title is required.';
  if (!form.date) errors.date = 'Date is required.';
  if (form.url.trim() && !isHttpUrl(form.url)) errors.url = 'Must start with http:// or https://.';
  form.links.forEach((l, index) => {
    if (l.url.trim() && !isHttpUrl(l.url))
      errors[`evidence-link.${index}`] = 'Must start with http:// or https://.';
  });
  return errors;
}

const list = (text) =>
  String(text || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
const num = (v) =>
  v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

export function evidencePayload(form) {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    date: form.date,
    sourceModule: form.sourceModule,
    url: form.url.trim() || null,
    technology: list(form.technology),
    tags: list(form.tags),
    programIds: form.programIds,
    verificationStatus: form.verificationStatus,
    metrics: {
      reach: num(form.metrics.reach),
      attendees: num(form.metrics.attendees),
      views: num(form.metrics.views),
      credits: num(form.metrics.credits),
    },
    files: [
      ...form.files,
      ...form.links
        .filter((l) => isHttpUrl(l.url))
        .map((l) => ({
          name: l.label.trim() || l.url.trim(),
          url: l.url.trim(),
          bytes: null,
          uploadedAt: null,
        })),
    ],
    notes: form.notes.trim(),
  };
}

/**
 * @param {object} props
 * @param {object|null} props.item the evidence to edit, or null for a new one
 * @param {object} [props.prefill] for a new item, the fields to start from (the guide's Add
 *   opens the editor on the source and program that would count)
 */
export default function EvidenceEditor({ item, prefill, programs, onClose, onSave, saving }) {
  const [form, setForm] = useState(() => evidenceForm(item || prefill));
  const [errors, setErrors] = useState({});
  const set = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const isNew = !item?.id;
  const imported = Boolean(item?.sourceId);
  // The record this row links to, and which of its boxes are the record's (none on an older server).
  const record = linkedRecord(item);
  const fromRecord = (key, hint) =>
    record?.owned.has(key)
      ? { readOnly: true, needed: false, hint: `From the record. Change it on ${record.page}.` }
      : { hint };
  // Whether a requirement must be picked, may be, or is not asked for, as the form stands now.
  const requirement = requirementState(form, programs, imported);

  // What each reading wrote, so the same document read again can correct its own answer.
  const wrote = useRef({});
  const scan = useDocumentScan({
    target: 'evidence',
    onAnswer: (answer, entry) => {
      const before = wrote.current;
      const fill = (held) => fillEvidence(held, before, answer?.fields, refKey(entry.vault));
      const filled = fill(form);
      wrote.current = filled.wrote;
      // Written into the form as it stands when React applies it, so a file added meanwhile is kept.
      setForm((held) => fill(held).form);
      return filled.words;
    },
  });
  const needed = scan.finished;

  const counted = programs.filter((p) => form.programIds.includes(p.id));
  const shelf = useFileShelf({
    files: form.files,
    tags: counted.slice(0, 5).map((p) => p.name),
    onAdd: (entries) => {
      setForm((f) => ({ ...f, files: withFiles(f.files, entries) }));
      return true;
    },
    onAdded: scan.run,
  });
  const changeFiles = (change) => setForm((f) => ({ ...f, files: change(f.files) }));

  const submit = async (event) => {
    event.preventDefault();
    // A box that is the record's is not checked here: it cannot be changed
    // here, so a fault in it must never hold the save of the row's own fields.
    const next = withoutRecordFields(validateEvidenceForm(form, requirement), record);
    setErrors(next);
    if (Object.keys(next).length) return;
    // The requirement goes only when it was changed here (requirementChange says why).
    const payload = {
      // The record's facts are not the row's to save (linkedRecord.js).
      ...withoutRecordFields(evidencePayload(form), record),
      ...requirementChange(form, item?.requirementId, requirement),
    };
    // The source is fixed by the import; a hand-made item keeps whatever was chosen.
    if (imported) delete payload.sourceModule;
    if (await onSave(payload)) onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form className="space-y-4" noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{isNew ? 'Add evidence' : 'Edit evidence'}</DialogTitle>
            <DialogDescription>
              Something that happened and can be shown. Evidence naming no program counts for every
              program. A row entered by hand (source Manual) needs a requirement to count toward,
              picked below, except in a program scored in credits.
            </DialogDescription>
          </DialogHeader>
          {imported && item.snapshot && (
            <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              Imported from {sourceLabel(item.sourceModule)} on{' '}
              {item.snapshot.capturedAt?.slice(0, 10)}: “{item.snapshot.title}”{' '}
              {item.snapshot.date ? `(${item.snapshot.date})` : ''}
            </p>
          )}
          <RecordNotice record={record} />
          <RecordEvidence record={record} />
          <div className="grid gap-3 md:grid-cols-2">
            <TextField
              id="evidence-title"
              needed={needed}
              label="Title *"
              value={form.title}
              onChange={set('title')}
              error={errors.title}
              className="md:col-span-2"
              {...fromRecord('title')}
            />
            <TextField
              id="evidence-date"
              needed={needed}
              label="Date *"
              type="date"
              value={form.date}
              onChange={set('date')}
              error={errors.date}
              {...fromRecord('date')}
            />
            <SelectField
              id="evidence-source"
              label="Source"
              value={form.sourceModule}
              onChange={set('sourceModule')}
              options={EVIDENCE_SOURCES.map((s) => ({ value: s, label: sourceLabel(s) }))}
              hint={imported ? 'Fixed by the import.' : undefined}
            />
            <TextField
              id="evidence-url"
              needed={needed}
              label="URL"
              type="url"
              placeholder="https://..."
              value={form.url}
              onChange={set('url')}
              error={errors.url}
              className="md:col-span-2"
              {...fromRecord('url')}
            />
            <TextAreaField
              id="evidence-description"
              needed={needed}
              label="Description"
              value={form.description}
              onChange={set('description')}
              className="md:col-span-2"
              {...fromRecord('description')}
            />
            <TextField
              id="evidence-technology"
              needed={needed}
              label="Technology"
              placeholder="Azure, Terraform (comma separated)"
              value={form.technology}
              onChange={set('technology')}
              {...fromRecord('technology')}
            />
            <TextField
              id="evidence-tags"
              needed={needed}
              label="Tags"
              placeholder="keynote, workshop (comma separated)"
              value={form.tags}
              onChange={set('tags')}
            />
            <TextField
              id="evidence-reach"
              needed={needed}
              label="Reach"
              type="number"
              min="0"
              value={form.metrics.reach}
              onChange={(v) => setForm((f) => ({ ...f, metrics: { ...f.metrics, reach: v } }))}
            />
            <TextField
              id="evidence-attendees"
              needed={needed}
              label="Attendees"
              type="number"
              min="0"
              value={form.metrics.attendees}
              onChange={(v) => setForm((f) => ({ ...f, metrics: { ...f.metrics, attendees: v } }))}
            />
            <TextField
              id="evidence-views"
              needed={needed}
              label="Views"
              type="number"
              min="0"
              value={form.metrics.views}
              onChange={(v) => setForm((f) => ({ ...f, metrics: { ...f.metrics, views: v } }))}
            />
            <TextField
              id="evidence-credits"
              needed={needed}
              label="Credits"
              type="number"
              min="0"
              value={form.metrics.credits}
              onChange={(v) => setForm((f) => ({ ...f, metrics: { ...f.metrics, credits: v } }))}
              hint="For a program scored in credits; readiness sums them."
            />
            <SelectField
              id="evidence-verification"
              label="Verification"
              value={form.verificationStatus}
              onChange={set('verificationStatus')}
              options={[
                { value: 'unverified', label: 'Unverified' },
                { value: 'verified', label: 'Verified' },
              ]}
              hint="Verified means a reviewer could confirm it from the URL or files."
            />
            <Field
              id="evidence-programs"
              label="Counts for"
              className="md:col-span-2"
              hint="Leave every box clear to count for all programs."
            >
              {/* A group, so the tick boxes are read with the label and the hint. */}
              <div
                role="group"
                aria-label="Counts for"
                aria-describedby="evidence-programs-hint"
                className="flex flex-wrap gap-2"
              >
                {programs.map((p) => (
                  <label key={p.id} className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={form.programIds.includes(p.id)}
                      onChange={() =>
                        set('programIds')(
                          form.programIds.includes(p.id)
                            ? form.programIds.filter((id) => id !== p.id)
                            : [...form.programIds, p.id]
                        )
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            </Field>
            <RequirementField
              form={form}
              state={requirement}
              error={errors.requirementId}
              onChange={set('requirementId')}
            />
            <section aria-labelledby="evidence-files" className="space-y-2 md:col-span-2">
              <h3 id="evidence-files" className="text-sm font-medium">
                Files
              </h3>
              <FileShelf
                files={form.files}
                shelf={shelf}
                busy={saving}
                scan={scan}
                onType={(key, documentType) =>
                  changeFiles((files) =>
                    files.map((f) => (fileKey(f) === key ? { ...f, documentType } : f))
                  )
                }
                onRemove={(key) => changeFiles((files) => files.filter((f) => fileKey(f) !== key))}
                empty="Certificates, photos, slides: choose one from the vault, or upload it here. A document added here is read, and what it says fills the empty boxes above."
              />
            </section>
            <div className="md:col-span-2">
              <LinkList
                idPrefix="evidence-link"
                title="Links"
                hint="Recordings, photos or decks that live on the web."
                rows={form.links}
                onChange={set('links')}
                errors={errors}
              />
            </div>
            <TextAreaField
              id="evidence-notes"
              label="Notes"
              value={form.notes}
              onChange={set('notes')}
              className="md:col-span-2"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || shelf.uploading}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isNew ? 'Add' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
