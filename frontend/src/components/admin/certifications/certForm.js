/**
 * The certification editor's form and what a save sends: the stored
 * certification as the form holds it (`initialForm`), the document a save
 * writes (`buildPayload`), and how a save's answer or refusal is read. Moved
 * out of CertEditor.jsx on 2026-12-26 unchanged, so that file holds the
 * editor's screen and this one its data rules.
 */
import { detectIssuer } from '@/lib/certIssuers';
import { emptyForm, fromIso, issuerOf, resolveImage, toIso } from './certView';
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
  publishRoleRefused,
  withoutPublicTicks,
} from './evidenceDocsModel';
import { prerequisiteIds } from './Prerequisites';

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
export function refusalWords(err, form) {
  if (evidenceFilesRefused(err)) return EVIDENCE_FILES_NOT_YET;
  if (prerequisitesRefused(err)) return PREREQUISITES_NOT_YET;
  if (publishRoleRefused(err, form)) return PUBLISH_ROLE_NEEDED;
  return err.message;
}

/**
 * What a save's answer means for the page: the certification as it should
 * now be held, and the toast to show. A server from before the Public tick
 * keeps the save and drops the tick silently, so the answer is compared
 * with what was sent; the page then holds what was stored, and says so.
 */
export function readSaveAnswer({ payload, answer, cert, isNew }) {
  const dropped = publicTicksDropped(payload, answer?.item);
  const kept = dropped ? withoutPublicTicks(payload) : payload;
  return {
    saved: isNew ? { _docId: answer.id, ...kept } : { ...cert, ...kept },
    toast: dropped
      ? { title: 'Saved without the Public ticks', description: PUBLIC_TICKS_NOT_YET }
      : { title: isNew ? 'Certification added' : 'Saved' },
  };
}
