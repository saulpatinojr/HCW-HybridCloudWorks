/**
 * verdict.js — from claims and findings to one verdict (ADR 0051).
 *
 *   CHANGES_REQUIRED     any blocking finding: a claim the documentation
 *                        contradicts, a secret, a placeholder, or a high
 *                        editorial finding the reviewer marked blocking.
 *   SIGN_OFF_WITH_FIXES  no blocking finding, but at least one high, medium
 *                        or low one.
 *   SIGN_OFF             nothing but notes.
 *
 * Unverified claims do not block (documentation can be silent), but they are
 * listed one by one with the reason, and when more than a quarter of the
 * factual claims could not be confirmed a medium finding says so, because
 * then the review checked less than it seems to.
 */
import { SEVERITIES, VERDICTS } from './model.js';

const UNVERIFIED_SHARE = 0.25;

/** The findings the source check produces: one blocking finding per contradicted claim, and the share note. */
export function claimFindings(claims) {
  const out = [];
  for (const c of claims) {
    if (c.status !== 'incorrect') continue;
    out.push({
      severity: 'high',
      area: 'facts',
      location: c.location || 'Quoted passage not found in the draft',
      quote: c.quote,
      issue: `The draft says: ${c.claim} The documentation says otherwise${c.evidence ? `: "${c.evidence}"` : '.'}`,
      correction: c.correction || 'Rewrite the sentence to match the documentation page.',
      source: c.source,
      blocking: true,
    });
  }
  const factual = claims.filter((c) => c.status !== 'opinion');
  const unverified = factual.filter((c) => c.status === 'unverified');
  if (factual.length && unverified.length / factual.length > UNVERIFIED_SHARE) {
    out.push({
      severity: 'medium',
      area: 'facts',
      location: 'Whole post',
      quote: '',
      issue: `${unverified.length} of ${factual.length} factual claims could not be confirmed from official documentation. They are listed under Claims with the reason.`,
      correction: 'Check those claims yourself, add the documentation link to the post, or soften the ones you cannot source.',
      source: null,
      blocking: false,
    });
  }
  return out;
}

const rank = (f) => SEVERITIES.indexOf(f.severity);

/** Findings sorted most serious first (blocking before non-blocking within a severity), numbered f1, f2, … */
export function orderFindings(findings) {
  return [...findings]
    .sort((a, b) => rank(a) - rank(b) || Number(b.blocking) - Number(a.blocking))
    .map((f, i) => ({ ...f, id: `f${i + 1}` }));
}

/** The verdict for a list of findings. */
export function verdictFor(findings) {
  if (findings.some((f) => f.blocking)) return VERDICTS.CHANGES_REQUIRED;
  if (findings.some((f) => f.severity !== 'note')) return VERDICTS.SIGN_OFF_WITH_FIXES;
  return VERDICTS.SIGN_OFF;
}

/** The counts the pages show without reading the lists. */
export function summarize(claims, findings) {
  const count = (status) => claims.filter((c) => c.status === status).length;
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
  return {
    claims: claims.length,
    verified: count('verified'),
    incorrect: count('incorrect'),
    unverified: count('unverified'),
    opinion: count('opinion'),
    findings: bySeverity,
    blocking: findings.filter((f) => f.blocking).length,
  };
}
