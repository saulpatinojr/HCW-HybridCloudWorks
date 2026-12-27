/**
 * The Programs tab's list: which programs are shown, and how the list is
 * filtered and sorted. Pure, so programList.test.js can pin it.
 *
 * A disabled program is not shown here at all (owner instruction
 * 2026-12-23): it is kept, with its history, on the Settings tab, where it
 * can be re-enabled. A program additional to another is shown with its
 * parent, so it is hidden while the parent is disabled.
 */
import {
  OPEN_STATES,
  currentState,
  latestApplicationFor,
  membershipOf,
  programById,
  programsInPlay,
} from './ambassadorModel';

/** The filter value for a program that has no application yet. */
export const NO_APPLICATION = 'none';

export const PROGRAM_SORTS = Object.freeze([
  { id: 'catalogue', label: 'Catalogue order' },
  { id: 'name', label: 'Name' },
  { id: 'state', label: 'Program state' },
  { id: 'progress', label: 'Application progress' },
  { id: 'date', label: 'Next date' },
]);

export const NO_FILTERS = Object.freeze({
  text: '',
  membership: '',
  application: '',
  provider: '',
});

/** Whether a program is offered: enabled, and under an enabled parent when it has one. */
function isOffered(program, byId) {
  if (program.enabled === false) return false;
  const parent = program.parentProgramId ? byId.get(program.parentProgramId) : null;
  return !parent || parent.enabled !== false;
}

/** The earliest of the days a program is waiting on that are today or later, or null. */
function nextDate(program, application, today) {
  // A program held from the first day waits on no application date and no window.
  if (program.joining) return null;
  const open = application && OPEN_STATES.includes(currentState(application.status));
  const days = [
    open ? application.submissionDeadline : null,
    program.membership?.due,
    program.membership?.opens,
    program.applicationWindow?.opens,
    program.applicationWindow?.closes,
  ].filter((day) => typeof day === 'string' && day.slice(0, 10) >= today);
  return days.length ? days.map((day) => day.slice(0, 10)).sort()[0] : null;
}

/**
 * One row per program shown, in catalogue order (a program additional to
 * another follows its parent): the program, its application, both states,
 * the completion percentage of an open application, and its next date.
 */
export function programRows(programs, applications, today) {
  const byId = programById(programs);
  return programsInPlay(programs)
    .filter((program) => isOffered(program, byId))
    .map((program, index) => {
      const application = latestApplicationFor(applications, program.id);
      return {
        program,
        application,
        index,
        membership: membershipOf(program),
        applicationState: application ? currentState(application.status) : NO_APPLICATION,
        percent: application?.lifecycle?.completion?.percent ?? null,
        nextDate: nextDate(program, application, today),
      };
    });
}

/** The rows that pass every filter that is set. `text` is looked for in the name, provider and category. */
export function filterRows(rows, filters = NO_FILTERS) {
  const text = String(filters.text || '')
    .trim()
    .toLowerCase();
  return rows.filter(({ program, membership, applicationState }) => {
    if (filters.membership && membership !== filters.membership) return false;
    if (filters.application && applicationState !== filters.application) return false;
    if (filters.provider && program.provider !== filters.provider) return false;
    if (!text) return true;
    return [program.name, program.provider, program.category].some((value) =>
      String(value || '')
        .toLowerCase()
        .includes(text)
    );
  });
}

// What needs attention soonest comes first.
export const MEMBERSHIP_ORDER = ['renewal_due', 'expired', 'active', 'denied', 'none'];
// Furthest along comes first.
const PROGRESS_ORDER = [
  'accepted',
  'submitted',
  'ready',
  'preparing',
  'interested',
  'denied',
  NO_APPLICATION,
];

const byName = (a, b) => String(a.program.name).localeCompare(String(b.program.name));

const SORTERS = {
  catalogue: (a, b) => a.index - b.index,
  name: byName,
  state: (a, b) =>
    MEMBERSHIP_ORDER.indexOf(a.membership) - MEMBERSHIP_ORDER.indexOf(b.membership) || byName(a, b),
  progress: (a, b) =>
    PROGRESS_ORDER.indexOf(a.applicationState) - PROGRESS_ORDER.indexOf(b.applicationState) ||
    (b.percent ?? -1) - (a.percent ?? -1) ||
    byName(a, b),
  // A program with no date ahead goes last.
  date: (a, b) =>
    String(a.nextDate || '9999').localeCompare(String(b.nextDate || '9999')) || byName(a, b),
};

/** The rows in the order `sort` names; an unknown name keeps catalogue order. */
export function sortRows(rows, sort = 'catalogue') {
  return [...rows].sort(SORTERS[sort] || SORTERS.catalogue);
}

/** The values each filter can offer: only those some shown program has. */
export function filterChoices(rows) {
  const present = (pick) => [...new Set(rows.map(pick).filter(Boolean))];
  return {
    memberships: present((row) => row.membership),
    applications: present((row) => row.applicationState),
    providers: present((row) => row.program.provider).sort((a, b) => a.localeCompare(b)),
  };
}
