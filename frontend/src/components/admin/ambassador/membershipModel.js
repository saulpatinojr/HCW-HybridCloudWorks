/**
 * Programs a person is a member of from the first day, and the tiers a year
 * builds toward. The rules the cards, the details dialog and the Settings
 * editor share.
 *
 * `joining` on a program says how its membership comes about: null means by
 * an application, `{ model: 'member', since }` means it is held from the
 * first day (the API's functions/src/lib/ambassador/joining-rule.js, which is
 * the authority; membershipModel.test.js runs both). `scoring.tiers` names the
 * tiers and the points each needs. The two are separate: a program may have
 * one, both or neither.
 *
 * A server from before `joining` leaves the field off every program and
 * refuses a save that names it, so `serverKeepsJoining` is asked before the
 * page offers to change it or to import a points sheet.
 */
import { evidenceRelevant, readinessUnit, todayIso } from './ambassadorModel';

const listOf = (value) => (Array.isArray(value) ? value : []);

export const isMemberFromStart = (program) => program?.joining?.model === 'member';

export const serverKeepsJoining = (programs) =>
  listOf(programs).some((program) => program && Object.hasOwn(program, 'joining'));

/** The applications that are being pursued as one: those of a program that decides on an application. */
export function applicationsThatCount(applications, programs) {
  const members = new Set(
    listOf(programs)
      .filter(isMemberFromStart)
      .map((program) => program.id)
  );
  return listOf(applications).filter((application) => !members.has(application.programId));
}

/** The badge of a member program, in place of the application's words. */
export const MEMBER_BADGE = Object.freeze({
  id: 'active',
  label: 'Member',
  tone: 'ok',
  help: 'A membership held from the first day: there is no application to decide.',
});

/** A program's tiers with a name and a number of points, lowest first. */
export function tiersOf(program) {
  if (readinessUnit(program) !== 'credits') return [];
  return listOf(program.scoring.tiers)
    .map((tier) => ({ label: String(tier?.label || ''), credits: Number(tier?.credits) }))
    .filter((tier) => tier.label && Number.isFinite(tier.credits))
    .sort((a, b) => a.credits - b.credits);
}

const pointsIn = (item) => Math.max(0, Number(item.metrics?.credits) || 0);

/**
 * Where a program's points stand in the calendar year of `today`: the total,
 * the tier reached (null below the first), the next one and the points still
 * to earn for it. The count starts again each January, as the API's readiness
 * does for a program scored in credits. Null for a program with no tiers.
 */
export function tierProgress(program, evidence, today = todayIso()) {
  const tiers = tiersOf(program);
  if (tiers.length === 0) return null;
  const year = today.slice(0, 4);
  const sum = listOf(evidence)
    .filter(
      (item) =>
        !item.softDeletedAt &&
        String(item.date || '').startsWith(`${year}-`) &&
        evidenceRelevant(item, program.id, program.parentProgramId)
    )
    .reduce((total, item) => total + pointsIn(item), 0);
  const total = Math.round(sum * 100) / 100;
  const next = tiers.find((tier) => tier.credits > total) || null;
  return {
    year,
    total,
    tiers,
    current: tiers.filter((tier) => tier.credits <= total).at(-1) || null,
    next,
    toNext: next ? Math.round((next.credits - total) * 100) / 100 : 0,
  };
}

/** Whether a program's card offers its points sheet: it has tiers, and the server can read one. */
export const takesPointsSheet = (program, programs) =>
  tiersOf(program).length > 0 && serverKeepsJoining(programs);

/**
 * What a new entry for a program starts as: made by hand, filed under it, and
 * under its first requirement that takes entries made by hand. A program
 * scored in points needs no requirement named: every tier reads one total.
 */
export function entryPrefill(program) {
  const takesHand = (requirement) => {
    const types = listOf(requirement.evidenceTypes);
    return types.length === 0 || types.includes('manual');
  };
  const requirement =
    readinessUnit(program) === 'credits' ? null : listOf(program.requirements).find(takesHand);
  return {
    sourceModule: 'manual',
    programIds: [program.id],
    ...(requirement ? { requirementId: requirement.id } : {}),
  };
}

// ── the Settings form ─────────────────────────────────────────────────────────

/** How a stored program was joined and its tiers, as the form holds them. */
export function membershipForm(program) {
  return {
    joining: {
      model: isMemberFromStart(program) ? 'member' : '',
      since: (isMemberFromStart(program) && program.joining.since) || '',
    },
    tiers: tiersOf(program),
  };
}

const joiningOf = ({ model, since }) =>
  model === 'member' ? { model: 'member', since: since || null } : null;

/** The tiers typed, checked: `{ tiers }`, lowest first, or `{ error }`. */
function checkedTiers(rows) {
  const tiers = rows.map((row) => ({
    label: String(row.label || '').trim(),
    credits: Number(row.credits),
  }));
  const seen = new Set();
  for (const [index, { label, credits }] of tiers.entries()) {
    if (!label) return { error: `Tier ${index + 1} needs a name.` };
    if (!Number.isInteger(credits) || credits < 1) {
      return { error: `Tier ${index + 1} needs a whole number of points, 1 or more.` };
    }
    if (seen.has(credits)) return { error: `Two tiers need ${credits} points. Change one.` };
    seen.add(credits);
  }
  return { tiers: tiers.sort((a, b) => a.credits - b.credits) };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The `joining` and `scoring` parts of a save, each only when it was changed:
 * an untouched save stays the request it always was, which an older server
 * takes. `{ value }`, or `{ error }`.
 */
export function membershipChange(form, opened) {
  const before = membershipForm(opened);
  const joining = joiningOf(form.joining || before.joining);
  const value = same(joining, joiningOf(before.joining)) ? {} : { joining };
  // Untouched tiers are not checked: a fault in what is stored must not hold a save of something else.
  if (!form.tiers || same(form.tiers, before.tiers)) return { value };
  const checked = checkedTiers(form.tiers);
  if (checked.error) return checked;
  if (!same(checked.tiers, before.tiers)) {
    value.scoring = checked.tiers.length ? { unit: 'credits', tiers: checked.tiers } : null;
  }
  return { value };
}
