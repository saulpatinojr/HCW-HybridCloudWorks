/**
 * cost/first-entries.js — adds the first ledger row for each AI subscription,
 * once, so the owner has a line to fill in and not an empty sheet.
 *
 * WHEN. The cost watch runs this (watch.js, from the checkAgentHealth timer):
 * it is already armed, already reads the ledger, and is the one part of this
 * page that writes without being asked. Reading the page never writes.
 *
 * ONCE. The ledger document keeps the services already dealt with in
 * `firstEntries`, written together with the rows under one ETag. So a row the
 * owner deletes does not come back, and a service the owner has listed
 * already is marked and left alone. A service added to the list later gets
 * its row on the next run.
 *
 * NOTHING INVENTED. No price, plan or renewal date: those are the owner's. An
 * empty renewal date raises no reminder, and an empty price adds nothing to a
 * total.
 */
import { AI_SERVICES, assignLedgerRows, firstEntryId } from './ai-services.js';
import { changeLedger } from './ledger-store.js';
import { MAX_ITEMS, newItem, normalizeFields } from './services.js';

const WITH_FIRST_ENTRY = AI_SERVICES.filter((service) => service.firstEntry);

/** The services the ledger has not dealt with yet. */
const pending = (state) => {
  const done = new Set(state.firstEntries ?? []);
  return WITH_FIRST_ENTRY.filter((service) => !done.has(service.id));
};

/** The ledger with the missing rows added. Pure; `added` is 0 when none was. */
export function withFirstEntries(state, at) {
  const assigned = assignLedgerRows(state.items);
  const items = [...state.items];
  const done = [...(state.firstEntries ?? [])];
  for (const service of pending(state)) {
    const { rows, doubtful } = assigned.get(service.id);
    const listed = rows.length + doubtful.length > 0;
    // A full ledger is left as it is, and tried again when there is room.
    if (!listed && items.length >= MAX_ITEMS) continue;
    if (!listed) items.push(newItem(normalizeFields({ ...service.firstEntry }), { id: firstEntryId(service.id), at }));
    done.push(service.id);
  }
  const changed = done.length > (state.firstEntries ?? []).length;
  return { changed, added: items.length - state.items.length, state: { ...state, items, firstEntries: done } };
}

/**
 * Add what is missing. Returns the ledger to go on with and how many rows
 * were added. Writes nothing when every service is dealt with.
 */
export async function ensureFirstEntries({ store, ledger, now }) {
  if (pending(ledger).length === 0) return { ledger, added: 0 };
  const { state, result } = await changeLedger(
    store,
    (current) => {
      const next = withFirstEntries(current, now().toISOString());
      return { write: next.changed, state: next.state, result: next.added };
    },
    { now }
  );
  return { ledger: state, added: result };
}
