/**
 * attention.js — what Ambassador needs from the owner, and by when (#1886,
 * phase 2). One list, read by the Dashboard's waiting list
 * (decision-center/sources.js) and by the Telegram reminders
 * (ambassador/reminder-rows.js), so the two can never disagree.
 *
 * Two kinds of item:
 *
 *   deadline  an application's submission deadline while it is open (the
 *             program's closing date until the owner types their own,
 *             deadline.js), and a
 *             held membership's renewal date or expiry. Said from the program's own lead time:
 *             `reminders.daysBeforeDeadline` for a submission,
 *             `reminders.daysBeforeRenewal` for a renewal or expiry
 *             (Settings tab; defaults 14 and 30).
 *   upkeep    a held membership whose upkeep rule is not met yet for the
 *             current period (for example, two published pieces a quarter). Due on the
 *             period's last day, said from `daysBeforeRenewal`, the program's
 *             longer lead time. It disappears as soon as the requirement is
 *             met. The title stays the same while the count changes (the
 *             count is in `detail`), so a reminder already sent is not sent
 *             again for each new piece.
 *
 * Pure: the caller reads the records. Deleted records are skipped here, so a
 * caller cannot forget to.
 */
import { upkeepProgress, daysUntil } from "./upkeep.js";
import {
  HELD_PROGRAM_STATES,
  programState,
  programsWithState,
  storedState,
} from "./lifecycle.js";
import { effectiveDeadline } from "./deadline.js";
import { isMemberFromStart } from "./joining-rule.js";
import { MAX_LEAD_DAYS } from "../reminders/settings.js";
import {
  ambassadorHref,
  ambassadorProgramHref,
} from "../decision-center/links.js";

/** The lead times a program gets when its Settings name none (model defaults). */
export const DEFAULT_LEAD_DAYS = Object.freeze({ deadline: 14, renewal: 30 });

/**
 * Each dated thing an application can need: the field, its verb, which lead
 * time it uses, and when it still matters. A submission deadline matters
 * while the application is open (Interested, Preparing or Ready). A renewal
 * or expiry date matters while the membership is held (Active or Renewal
 * due) and after it has expired, and is read from the cycle that was Accepted, which stays the
 * membership's dates while a new application is being prepared.
 */
export const APPLICATION_DATES = Object.freeze([
  { field: "submissionDeadline", verb: "Submit", lead: "deadline", when: "open" },
  { field: "renewalDate", verb: "Renew", lead: "renewal", when: "held" },
  { field: "expirationDate", verb: "Expires", lead: "renewal", when: "held" },
]);

/** The date an item is due on, or null when it does not matter today. */
function dueDate(date, application, state, membership, { program, today }) {
  if (date.when === "open") {
    return state === "open" ? effectiveDeadline(application, program, today) : null;
  }
  // Expired stays listed, overdue, until a new application is accepted.
  if (![...HELD_PROGRAM_STATES, "expired"].includes(membership.state)) return null;
  return date.field === "renewalDate" ? membership.renewalDate : membership.endDate;
}

const isLive = (record) => record && !record.softDeletedAt;

const leadDays = (program, kind) => {
  const stored =
    kind === "deadline"
      ? program?.reminders?.daysBeforeDeadline
      : program?.reminders?.daysBeforeRenewal;
  // Held to the reminders sheet's own limit here, once, so the Dashboard and
  // Telegram start an item on the same day (review of #1894).
  return Number.isInteger(stored) && stored >= 0
    ? Math.min(stored, MAX_LEAD_DAYS)
    : DEFAULT_LEAD_DAYS[kind];
};

/** The dated items of one application: one per date that still matters today. */
function applicationItems(application, program, today) {
  // Nothing is submitted or renewed where the membership is held from the first day.
  if (isMemberFromStart(program)) return [];
  const name =
    program?.name ||
    application.title ||
    application.programId ||
    "Ambassador application";
  const state = storedState(application, program);
  const membership = programState({ program, application, today });
  return APPLICATION_DATES.map((date) => ({
    date,
    due: dueDate(date, application, state, membership, { program, today }),
  }))
    .filter(({ due }) => typeof due === "string" && due)
    .map(({ date, due }) => ({
      key: `${application.id}:${date.field}`,
      kind: "deadline",
      programId: application.programId,
      recordId: application.id,
      title: `${date.verb}: ${name}`,
      due: due.slice(0, 10),
      leadDays: leadDays(program, date.lead),
      daysLeft: null,
      href: ambassadorHref(application.id),
      detail: "",
      status: state === "open" ? "interested" : state,
      field: date.field,
    }));
}

/** A held membership's activity requirement, or null when it is met or there is none. */
function upkeepItem(program, evidence, today) {
  if (
    program.enabled === false ||
    !HELD_PROGRAM_STATES.includes(program.membershipStatus)
  )
    return null;
  const progress = upkeepProgress(program, evidence, today);
  if (!progress || progress.current.met) return null;
  const { current, minCount } = progress;
  return {
    key: `${program.id}:upkeep:${current.start}`,
    kind: "upkeep",
    programId: program.id,
    recordId: program.id,
    title: `${program.name}: ${current.label} activity requirement not yet met`,
    due: current.end,
    leadDays: leadDays(program, "renewal"),
    daysLeft: current.daysLeft,
    href: ambassadorProgramHref(program.id),
    detail: `${current.count} of ${minCount} recorded for ${current.label}; the period ends ${current.end}`,
  };
}

/**
 * @param {{ programs: object[], applications: object[], evidence: object[], today: string }} input
 *        `today` as YYYY-MM-DD (UTC)
 * @returns {Array<{
 *   key: string, kind: 'deadline'|'upkeep', programId: string, recordId: string,
 *   title: string, due: string, leadDays: number, daysLeft: number,
 *   href: string, detail: string, status?: string, field?: string,
 * }>} every item, whether or not it is inside its lead time yet
 */
export function ambassadorAttention({
  programs = [],
  applications = [],
  evidence = [],
  today,
}) {
  const live = applications.filter(isLive);
  // Each program with its state worked out from its application (lifecycle.js).
  const byId = new Map(
    programsWithState(programs.filter(isLive), live, today).map((program) => [
      program.id,
      program,
    ]),
  );
  const deadlines = live
    .flatMap((application) =>
      applicationItems(
        application,
        byId.get(application.programId) || null,
        today,
      ),
    )
    .map((item) => ({ ...item, daysLeft: daysUntil(item.due, today) }));
  const upkeep = [...byId.values()]
    .map((program) => upkeepItem(program, evidence, today))
    .filter(Boolean);
  return [...deadlines, ...upkeep];
}

/** Whether an item is inside its lead time (or past due) on `today`. */
export const isDueSoon = (item) =>
  item.daysLeft !== null && item.daysLeft <= item.leadDays;
