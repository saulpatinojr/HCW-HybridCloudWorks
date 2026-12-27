/**
 * What the Dashboard's readiness cards, the Applications table and the
 * Settings catalogue can be filtered and sorted by. Pure, so
 * listViews.test.js can pin it; tableSort.js does the sorting itself, and the
 * Programs tab has its own bar (programList.js).
 */
import {
  APPLICATION_STATUSES,
  currentState,
  latestApplicationFor,
  membershipOf,
} from './ambassadorModel';
import { MEMBERSHIP_ORDER, NO_APPLICATION, NO_FILTERS, filterRows } from './programList';
import { sortTable } from './tableSort';

/** Where an application's state stands on the way to a decision; none is before them all. */
const stage = (state) => APPLICATION_STATUSES.indexOf(state);

/* Settings: the catalogue. */

export const OFFERED = Object.freeze([
  { value: '', label: 'All programs' },
  { value: 'enabled', label: 'Enabled only' },
  { value: 'disabled', label: 'Disabled only' },
]);

const CATALOGUE_VALUES = {
  program: (row) => row.program.name,
  offered: (row) => (row.program.enabled === false ? 1 : 0),
  state: (row) => MEMBERSHIP_ORDER.indexOf(row.membership),
  application: (row) => stage(row.applicationState),
};

/**
 * The catalogue's rows as asked for. Each keeps `index`, its place in the
 * catalogue's own order, because that is what the Order arrows change.
 */
export function catalogueRows(
  ordered,
  applications,
  { text = '', offered = '', sort = null } = {}
) {
  const rows = ordered
    .map((program, index) => {
      const application = latestApplicationFor(applications, program.id);
      return {
        program,
        application,
        index,
        membership: membershipOf(program),
        applicationState: application ? currentState(application.status) : NO_APPLICATION,
      };
    })
    .filter(({ program }) => !offered || (program.enabled !== false) === (offered === 'enabled'));
  return sortTable(filterRows(rows, { ...NO_FILTERS, text }), sort, CATALOGUE_VALUES);
}

/* Applications: the table. */

/** The applications in the order asked for; `byId` names their programs. */
export function sortApplications(applications, sort, byId) {
  return sortTable(applications, sort, {
    program: (a) => byId.get(a.programId)?.name || a.title,
    status: (a) => stage(currentState(a.status)),
    deadline: (a) => a.submissionDeadline,
    evidence: (a) => (a.evidenceIds || []).length,
    updated: (a) => a.updatedAt,
  });
}

/* Dashboard: the readiness cards. */

export const READINESS_SORTS = Object.freeze([
  { value: '', label: 'Sort: usual order' },
  { value: 'name', label: 'Sort: name' },
  { value: 'ready', label: 'Sort: most ready' },
  { value: 'open', label: 'Sort: least ready' },
  { value: 'deadline', label: 'Sort: next deadline' },
]);

const CARD_SORTS = {
  name: { id: 'name', dir: 'asc' },
  ready: { id: 'score', dir: 'desc' },
  open: { id: 'score', dir: 'asc' },
  deadline: { id: 'deadline', dir: 'asc' },
};

/** One card per pursued application whose program is known. */
export function readinessCards(pursued, byId) {
  return pursued
    .map((application) => ({ application, program: byId.get(application.programId) }))
    .filter(({ program }) => program);
}

/** The providers the cards name, as choices, "All providers" first. */
export function providerChoices(cards) {
  const names = [...new Set(cards.map(({ program }) => program.provider).filter(Boolean))];
  return [
    { value: '', label: 'All providers' },
    ...names.sort((a, b) => a.localeCompare(b)).map((name) => ({ value: name, label: name })),
  ];
}

/** The cards in the order asked for; `readinessById` holds each program's readiness once it is read. */
export function sortCards(cards, sort, readinessById) {
  return sortTable(cards, CARD_SORTS[sort] || null, {
    name: ({ program }) => program.name,
    score: ({ program }) => readinessById[program.id]?.score,
    deadline: ({ application }) => application.submissionDeadline,
  });
}
