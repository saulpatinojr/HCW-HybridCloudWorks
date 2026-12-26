/**
 * Add or edit one certification, in the shared dialog (ADR 0033 §2:
 * `ui/dialog`, so role="dialog", Escape, the focus trap and the overlay come
 * from Radix rather than a hand-built overlay). Saving POSTs a new cert or
 * PATCHes an existing one through `cms/certifications` and hands the saved
 * row back with `onSaved`; the badge image uploads through
 * `cms/uploads/certifications`, which stores it as a 512 × 512 PNG whatever
 * was picked (SVG included) and answers the stored `url`, which is what is
 * kept here — never the path this side guessed from the file name.
 *
 * The form validates before it sends — the same rules the API enforces —
 * and says which field is wrong beside it. Save and upload each have an
 * in-flight guard held in a ref, so a double click sends one request.
 *
 * ABANDONED UPLOADS ARE DELETED. A badge uploaded and then cancelled used to
 * sit in the container until the nightly cleanup's seven-day rule; on Cancel
 * every blob this editor uploaded and did not save is deleted through
 * `DELETE cms/certifications/images`, best-effort. Cancel is disabled while
 * an upload is in flight so there is never a blob the editor does not know
 * about.
 *
 * A saved certification also lists its pieces in the Pipeline below the form
 * (CertPipeline, #1886), outside the <form> so the hand-off dialog's own
 * submit never reaches this form's save.
 *
 * THE IMAGE LINK CAN BE PICKED FROM THE IMAGE GALLERY (#1951), with the Pick
 * button beside Image URL (PickImageButton, which says why sitting inside
 * this form does not let its dialog send it). The pick fills the field
 * through the same `set` typing uses, so it is checked on save like typed
 * text. It is a second way in beside the upload box above it, which is
 * unchanged: the upload stores a new 512 × 512 badge, the pick reuses a
 * picture the gallery already holds, as it is. A picked picture is not one
 * of this editor's uploads, so Cancel never deletes it.
 *
 * THE STUDY GUIDE LINK (#1984) is the address of the page that lists the
 * exam's weighted skill areas. It is a third link, beside the verify link
 * (proof the certification is held) and the provider's Learn page (about the
 * certification), and it is the one a study guide run reads: the Listen &
 * Learn form fills its own link box from it when this certification is
 * picked there. It is kept in the admin record only and is never published.
 * A link must be a whole `https://` address of 2,048 characters at most, the
 * server's own rule (lib/studyGuideLink.js). A save names the link only when
 * the owner changed it: the new text, or `null` when a stored link was
 * cleared. Left as it was, it is left out of the save, so the server keeps
 * what it stores, and a server that does not know the field yet is never
 * sent it by a save that did not touch it (`studyGuideChange`, below).
 *
 * EVIDENCE HAS TWO WAYS IN. "From URL" adds a label and a link row, as
 * before. "From Docs" opens the Doc Vault's list and adds what is ticked
 * there (EvidenceDocs.jsx). The certification keeps a reference to each
 * document, never a copy, in `evidenceFiles`, a field of the admin record
 * that is never published. A save names that field only when the owner
 * changed the list (`evidenceFilesChange`), for the same reason as the study
 * guide link; a server that does not know the field yet refuses such a save,
 * and the editor then says so in plain words and keeps the form open.
 */
import React, { useRef, useState } from 'react';
import { postJSON, sendJSON } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { Award, Loader2, GraduationCap, Plus, Trash2, Wand2 } from 'lucide-react';
import PickImageButton from '@/components/admin/shared/PickImageButton';
import { PickRow } from '@/components/admin/shared/PickRecordButton';
import { detectIssuer, getLearnUrl } from '@/lib/certIssuers';
import {
  COLLECTION,
  emptyForm,
  fromIso,
  issuerOf,
  resolveImage,
  toIso,
  validateCertForm,
} from './certView';
import {
  BadgeImageField,
  DisplayOrderField,
  IMAGE_RULES,
  IssuerField,
  VisibilityFlags,
} from './editorFields';
import CertPipeline from './CertPipeline';
import { EvidenceDocRows, EvidenceDocsButton, PublicTick, useEvidenceDocs } from './EvidenceDocs';
import {
  EVIDENCE_FILES_NOT_YET,
  docRows,
  evidenceFilesChange,
  evidenceFilesRefused,
  PREREQUISITES_NOT_YET,
  prerequisitesChange,
  prerequisitesRefused,
  PUBLIC_TICKS_NOT_YET,
  PUBLISH_ROLE_NEEDED,
  publicTicksDropped,
  withoutPublicTicks,
  publishRoleRefused,
} from './evidenceDocs';
import Prerequisites, { prerequisiteIds } from './Prerequisites';

const linkRows = (value) =>
  Array.isArray(value)
    ? value.map((row) =>
        typeof row === 'string'
          ? { label: row, url: row }
          : {
              label: row?.label || '',
              url: row?.url || '',
              // The owner's tick that a visitor may see this link; kept only when it is exactly true.
              ...(row?.public === true ? { public: true } : {}),
            }
      )
    : [];

export function initialForm(cert) {
  return {
    ...emptyForm,
    ...cert,
    name: cert.name || '',
    code: cert.code || '',
    verifyUrl: cert.verifyUrl || '',
    issuer: issuerOf(cert) === 'Unknown' && !cert._docId ? '' : issuerOf(cert),
    issueDate: toIso(cert.issueDate),
    expDate: toIso(cert.expDate),
    renewalDate: toIso(cert.renewalDate),
    renewalRequirements: cert.renewalRequirements || '',
    description: cert.description || '',
    imageUrl: cert.imageUrl || resolveImage(cert) || '',
    learnUrl: cert.learnUrl || '',
    studyGuideUrl: typeof cert.studyGuideUrl === 'string' ? cert.studyGuideUrl : '',
    evidence: linkRows(cert.evidence),
    evidenceFiles: docRows(cert.evidenceFiles),
    prerequisites: prerequisiteIds(cert.prerequisites),
    relatedLearning: linkRows(cert.relatedLearning),
  };
}

const cleanLinks = (rows) =>
  (rows || [])
    .map((row) => ({ label: String(row.label || '').trim(), url: String(row.url || '').trim() }))
    .filter((row) => row.url)
    .map((row) => ({ label: row.label || row.url, url: row.url }));

/** The evidence links as a save names them: the same rows, each with its public tick when it has one. */
const cleanEvidence = (rows) =>
  (rows || [])
    .map((row) => ({
      label: String(row.label || '').trim(),
      url: String(row.url || '').trim(),
      public: row.public === true,
    }))
    .filter((row) => row.url)
    .map((row) => ({
      label: row.label || row.url,
      url: row.url,
      ...(row.public ? { public: true } : {}),
    }));

/**
 * The study guide link as a save names it, and only when the owner changed
 * it: `{ studyGuideUrl }` with the new text (without the spaces around it),
 * or with `null` when a stored link was cleared. `{}` when the box holds what
 * the certification stores, which for one that stores none is an empty box.
 *
 * @param {object} form the editor's form
 * @param {object} [cert] the certification as it is stored; none for a new one
 */
export function studyGuideChange(form, cert) {
  const s = (v) => (typeof v === 'string' ? v.trim() : '');
  const typed = s(form.studyGuideUrl);
  return typed === s(cert?.studyGuideUrl) ? {} : { studyGuideUrl: typed || null };
}

/**
 * The document a save writes. Dates are plain calendar days; order 0 is kept.
 * `cert` is the certification as it is stored (none for a new one): the
 * study guide link is compared with it and sent only when it changed.
 */
export function buildPayload(form, cert) {
  const s = (v) => String(v ?? '').trim();
  const canonicalIssuer = detectIssuer(form.issuer)?.name || s(form.issuer) || 'Unknown';
  // Blank means unordered (999); an explicit 0 is a real first place.
  const blankOrder =
    form.display_order === '' || form.display_order === null || form.display_order === undefined;
  const order = blankOrder ? 999 : Number(form.display_order);
  return {
    name: s(form.name),
    code: s(form.code) || null,
    // No `vendor`: the site works out the vendor from the issuer whenever it
    // shows a cert (getVendorForIssuer), and the server refuses the field, so
    // sending it failed every save (#1663).
    issuer: canonicalIssuer,
    issueDate: fromIso(form.issueDate),
    expDate: fromIso(form.expDate),
    renewalDate: fromIso(form.renewalDate),
    renewalRequirements: s(form.renewalRequirements) || null,
    verifyUrl: s(form.verifyUrl) || null,
    learnUrl: s(form.learnUrl) || null,
    ...studyGuideChange(form, cert),
    imageUrl: s(form.imageUrl) || null,
    description: s(form.description) || null,
    evidence: cleanEvidence(form.evidence),
    ...evidenceFilesChange(form, cert),
    ...prerequisitesChange(form, cert),
    relatedLearning: cleanLinks(form.relatedLearning),
    display: Boolean(form.display),
    certState: Boolean(form.certState),
    featured: Boolean(form.featured),
    display_order: Number.isInteger(order) && order >= 0 ? order : 999,
  };
}

/** A refused save in words: the sentence for a refusal this editor knows, else the server's own. */
function refusalWords(err, form) {
  if (evidenceFilesRefused(err)) return EVIDENCE_FILES_NOT_YET;
  if (prerequisitesRefused(err)) return PREREQUISITES_NOT_YET;
  if (publishRoleRefused(err, form)) return PUBLISH_ROLE_NEEDED;
  return err.message;
}

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function imageProblem(file) {
  if (!file.type.startsWith('image/')) return { title: 'Not an image', description: file.type };
  if (file.size > IMAGE_RULES.maxBytes) {
    return { title: 'Image too large', description: `Max ${IMAGE_RULES.maxLabel}` };
  }
  return null;
}

/** The blob path of an upload this editor made, from the URL the API answered. */
export function uploadedPathFromUrl(url) {
  const match = /\/api\/public\/media\/certifications\/(.+)$/.exec(String(url || ''));
  return match ? decodeURIComponent(match[1]) : null;
}

function useImageUpload(cert, set, toast, uploaded) {
  const [uploading, setUploading] = useState(false);
  const inFlight = useRef(false);

  const upload = async (file) => {
    if (!file || inFlight.current) return;
    const problem = imageProblem(file);
    if (problem) {
      toast({ ...problem, variant: 'destructive' });
      return;
    }
    inFlight.current = true;
    setUploading(true);
    try {
      const ext = (file.name.split('.').pop() || 'png').toLowerCase();
      const id = cert._docId || `new-${Date.now()}`;
      const path = `${id}/images/badge-${Date.now()}.${ext}`;
      const result = await postJSON('cms/uploads/certifications', {
        path,
        contentType: file.type || 'image/png',
        dataBase64: await readAsBase64(file),
      });
      uploaded.current.push({ path: uploadedPathFromUrl(result.url) || path, url: result.url });
      set('imageUrl', result.url);
      toast({ title: 'Image uploaded' });
    } catch (err) {
      console.error('[Certifications] upload failed', err);
      toast({ title: 'Upload failed', description: err.message, variant: 'destructive' });
    } finally {
      inFlight.current = false;
      setUploading(false);
    }
  };
  return { uploading, upload };
}

/** Delete every upload this editor made except the one `keepUrl` names. Best-effort. */
async function discardUploads(uploaded, keepUrl) {
  const stale = uploaded.current.filter((entry) => entry.url !== keepUrl);
  uploaded.current = uploaded.current.filter((entry) => entry.url === keepUrl);
  await Promise.all(
    stale.map((entry) =>
      sendJSON('cms/certifications/images', 'DELETE', { path: entry.path }).catch((err) =>
        console.warn('[Certifications] could not delete abandoned upload', entry.path, err?.message)
      )
    )
  );
}

function useSave({ cert, form, setErrors, onSaved, onClose, toast, uploaded }) {
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const isNew = !cert._docId;

  const save = async () => {
    if (inFlight.current) return;
    const errors = validateCertForm(form);
    setErrors(errors);
    if (Object.keys(errors).length) {
      toast({ title: 'Fix the highlighted fields', variant: 'destructive' });
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      const payload = buildPayload(form, cert);
      // The server stamps _createdAt/_updatedAt.
      const answer = isNew
        ? await postJSON(`cms/${COLLECTION}`, payload)
        : await sendJSON(`cms/${COLLECTION}/${cert._docId}`, 'PATCH', payload);
      // A server from before the Public tick keeps the save and drops the
      // tick silently; the page then holds what was stored, and says so.
      const dropped = publicTicksDropped(payload, answer?.item);
      const kept = dropped ? withoutPublicTicks(payload) : payload;
      onSaved(isNew ? { _docId: answer.id, ...kept } : { ...cert, ...kept });
      // Uploads replaced by a later upload or a typed URL are not referenced by the saved row.
      await discardUploads(uploaded, payload.imageUrl);
      toast(
        dropped
          ? { title: 'Saved without the Public ticks', description: PUBLIC_TICKS_NOT_YET }
          : { title: isNew ? 'Certification added' : 'Saved' }
      );
      onClose();
    } catch (err) {
      toast({
        title: 'Save failed',
        description: refusalWords(err, form),
        variant: 'destructive',
      });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  return { saving, save, isNew };
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-xs text-bad" role="alert">
      {message}
    </p>
  );
}

/** The ids of the lines that describe a box: its problem, when it has one, and its hint. */
const describedBy = (id, error, hint) =>
  [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;

/**
 * `action` is a button drawn beside the input, such as a Pick button
 * (PickRow). `hint` is one line under the box that says what it is for; a
 * screen reader reads it with the box.
 */
function TextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  className = 'col-span-2',
  type,
  error,
  min,
  action,
  hint,
}) {
  return (
    <div className={className}>
      <Label className="text-xs" htmlFor={id}>
        {label}
      </Label>
      <PickRow action={action}>
        <Input
          id={id}
          type={type}
          min={min}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy(id, error, hint)}
        />
      </PickRow>
      <FieldError id={`${id}-error`} message={error} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

function LearnUrlField({ form, set, toast, error }) {
  const autoSuggest = () => {
    const url = getLearnUrl(form.issuer, form.code);
    if (!url) {
      toast({
        title: 'No mapping yet',
        description: `Pick a known issuer or add ${form.issuer || 'this issuer'} to certIssuers.js.`,
        variant: 'destructive',
      });
      return;
    }
    set('learnUrl', url);
    toast({ title: 'Learn URL filled', description: url });
  };
  return (
    <div className="col-span-2">
      <Label className="text-xs flex items-center justify-between" htmlFor="cert-learn-url">
        <span className="flex items-center gap-1.5">
          <GraduationCap className="h-3.5 w-3.5" />
          Provider Learn page
        </span>
        <button
          type="button"
          onClick={autoSuggest}
          className="inline-flex items-center gap-1 text-xs font-semibold text-foreground underline underline-offset-2"
        >
          <Wand2 className="h-3 w-3" /> Auto-suggest
        </button>
      </Label>
      <Input
        id="cert-learn-url"
        value={form.learnUrl}
        onChange={(e) => set('learnUrl', e.target.value)}
        placeholder="https://learn.microsoft.com/en-us/credentials/certifications/…"
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? 'cert-learn-url-error' : undefined}
      />
      <FieldError id="cert-learn-url-error" message={error} />
      <p className="text-xs text-muted-foreground mt-1">
        Used to link this cert to the official learning path on the provider site.
      </p>
    </div>
  );
}

/**
 * Label + URL rows: evidence of the cert, or related learning. `addLabel`
 * names the button that adds a link row. A list with a second way in (the
 * evidence's Doc Vault documents) hands its own rows in `extraRows`, its
 * button in `extraActions`, and says with `hasExtra` that it holds some.
 */
function LinkListField({
  idPrefix,
  title,
  hint,
  rows,
  onChange,
  errors,
  addLabel = `Add ${title.toLowerCase()}`,
  addTitle,
  extraRows = null,
  extraActions = null,
  hasExtra = false,
  publicTick = false,
}) {
  const update = (index, key, value) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  return (
    <fieldset
      className="col-span-2 space-y-2 rounded-md border border-border p-3"
      aria-describedby={hint ? `cert-${idPrefix}-hint` : undefined}
    >
      <legend className="px-1 text-xs font-medium">{title}</legend>
      {/* The group names this line as its description, so it is read with the list. */}
      <p id={`cert-${idPrefix}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
      {rows.length === 0 && !hasExtra && <p className="text-xs text-muted-foreground">None yet.</p>}
      {rows.map((row, index) => {
        const error = errors[`${idPrefix}.${index}`];
        return (
          <div
            key={index}
            className={`grid gap-2 items-start ${publicTick ? 'grid-cols-[1fr_2fr_auto_auto]' : 'grid-cols-[1fr_2fr_auto]'}`}
          >
            <div>
              <Label className="text-xs" htmlFor={`cert-${idPrefix}-${index}-label`}>
                Label
              </Label>
              <Input
                id={`cert-${idPrefix}-${index}-label`}
                value={row.label}
                onChange={(e) => update(index, 'label', e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs" htmlFor={`cert-${idPrefix}-${index}-url`}>
                URL
              </Label>
              <Input
                id={`cert-${idPrefix}-${index}-url`}
                type="url"
                placeholder="https://..."
                value={row.url}
                onChange={(e) => update(index, 'url', e.target.value)}
                aria-invalid={Boolean(error) || undefined}
                aria-describedby={error ? `cert-${idPrefix}-${index}-error` : undefined}
              />
              <FieldError id={`cert-${idPrefix}-${index}-error`} message={error} />
            </div>
            {publicTick && (
              <div className="mt-6">
                <PublicTick
                  id={`cert-${idPrefix}-${index}-public`}
                  checked={row.public === true}
                  onChange={(on) => update(index, 'public', on)}
                  name={row.label || row.url || `link ${index + 1}`}
                />
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="mt-5 h-8 px-2 text-bad"
              aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        );
      })}
      {extraRows}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          title={addTitle}
          onClick={() => onChange([...rows, { label: '', url: '' }])}
        >
          <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" /> {addLabel}
        </Button>
        {extraActions}
      </div>
    </fieldset>
  );
}

export default function CertEditor({ cert, allCerts, onClose, onSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => initialForm(cert));
  const [errors, setErrors] = useState({});
  const uploaded = useRef([]);
  const set = (k, v) => {
    setForm((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const { uploading, upload } = useImageUpload(cert, set, toast, uploaded);
  const { saving, save, isNew } = useSave({
    cert,
    form,
    setErrors,
    onSaved,
    onClose,
    toast,
    uploaded,
  });
  const busy = saving || uploading;
  const docs = useEvidenceDocs(form.evidenceFiles, (rows) => set('evidenceFiles', rows));

  const cancel = () => {
    if (busy) return;
    // Nothing saved, so nothing this editor uploaded is referenced.
    discardUploads(uploaded, null);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
        onInteractOutside={(event) => busy && event.preventDefault()}
      >
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {isNew ? 'Add Certification' : 'Edit Certification'}
            </DialogTitle>
            <DialogDescription>
              Dates are calendar days. Only certifications with Show on About page ticked are
              published, at the next Update Cert Catalog.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="cert-name"
              label="Name *"
              value={form.name}
              onChange={(v) => set('name', v)}
              placeholder="Google Cloud Professional Cloud Architect"
              error={errors.name}
            />
            <TextField
              id="cert-code"
              label="Code"
              className=""
              value={form.code}
              onChange={(v) => set('code', v)}
              placeholder="PCA"
            />
            <IssuerField form={form} set={set} allCerts={allCerts} />
            <TextField
              id="cert-issue-date"
              label="Issue date"
              className=""
              type="date"
              value={form.issueDate}
              onChange={(v) => set('issueDate', v)}
              error={errors.issueDate}
            />
            <TextField
              id="cert-exp-date"
              label="Expiration date"
              className=""
              type="date"
              value={form.expDate}
              onChange={(v) => set('expDate', v)}
              error={errors.expDate}
            />
            <TextField
              id="cert-renewal-date"
              label="Renewal date"
              className=""
              type="date"
              value={form.renewalDate}
              onChange={(v) => set('renewalDate', v)}
              error={errors.renewalDate}
            />
            <div>
              <Label className="text-xs" htmlFor="cert-renewal-requirements">
                Renewal requirements
              </Label>
              <Input
                id="cert-renewal-requirements"
                value={form.renewalRequirements}
                onChange={(e) => set('renewalRequirements', e.target.value)}
                placeholder="Free renewal assessment on Learn; opens 180 days before expiry"
              />
            </div>
            <TextField
              id="cert-verify-url"
              label="Verify URL"
              value={form.verifyUrl}
              onChange={(v) => set('verifyUrl', v)}
              placeholder="https://www.credly.com/badges/…"
              error={errors.verifyUrl}
            />
            <LearnUrlField form={form} set={set} toast={toast} error={errors.learnUrl} />
            <TextField
              id="cert-study-guide-url"
              label="Study guide link"
              type="url"
              value={form.studyGuideUrl}
              onChange={(v) => set('studyGuideUrl', v)}
              placeholder="https://learn.microsoft.com/credentials/certifications/resources/study-guides/…"
              error={errors.studyGuideUrl}
              hint="The page that lists the exam’s weighted skill areas. Listen & Learn reads it when it makes a course."
            />
            <BadgeImageField
              imageUrl={form.imageUrl}
              uploading={uploading}
              onFile={upload}
              onClear={() => set('imageUrl', '')}
            />
            <TextField
              id="cert-image-url"
              label="Image URL"
              value={form.imageUrl}
              onChange={(v) => set('imageUrl', v)}
              placeholder="https://images.credly.com/size/340x340/…"
              error={errors.imageUrl}
              action={<PickImageButton onPick={(link) => set('imageUrl', link)} />}
            />
            <div className="col-span-2">
              <Label className="text-xs" htmlFor="cert-description">
                Description / story (optional)
              </Label>
              <Textarea
                id="cert-description"
                rows={3}
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                placeholder="Why this matters, what I learned, where I used it…"
              />
            </div>
            <LinkListField
              idPrefix="evidence"
              title="Evidence"
              hint="Transcript, badge page, exam result: a link (From URL), or a document kept in the Doc Vault (From Docs). Tick Public on the ones a visitor may see on the About page; the rest stay private. Each is kept once, here; an Ambassador evidence row filed from this certification shows them."
              rows={form.evidence}
              onChange={(rows) => set('evidence', rows)}
              errors={errors}
              addLabel="From URL"
              addTitle="Add evidence as a link"
              extraRows={<EvidenceDocRows docs={docs} />}
              extraActions={<EvidenceDocsButton docs={docs} />}
              hasExtra={form.evidenceFiles.length > 0}
              publicTick
            />
            <Prerequisites
              ids={form.prerequisites}
              onChange={(ids) => set('prerequisites', ids)}
              allCerts={allCerts}
              ownId={cert._docId}
            />
            <LinkListField
              idPrefix="relatedLearning"
              title="Related learning"
              hint="Courses, labs or Listen & Learn chapters that prepare for this certification."
              rows={form.relatedLearning}
              onChange={(rows) => set('relatedLearning', rows)}
              errors={errors}
            />
            <DisplayOrderField
              form={form}
              set={set}
              allCerts={allCerts}
              docId={cert._docId}
              error={errors.display_order}
            />
            <VisibilityFlags form={form} set={set} />
          </div>
          <DialogFooter className="gap-2 border-t pt-4 sm:gap-0">
            <Button type="button" variant="outline" onClick={cancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isNew ? 'Add' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
        <CertPipeline cert={cert} />
      </DialogContent>
    </Dialog>
  );
}
