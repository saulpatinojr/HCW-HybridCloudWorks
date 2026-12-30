/**
 * brain-capture/router-switch.js — the capture router's kill switch (#2476,
 * Part A, slice one, step 4): one record in the owner's partition of the
 * brain's store, `capture-router`. The router reads it before every capture
 * (router.js); only the owner's captures window writes it (window.js).
 */
import { RECORDS } from '../brain/model.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { ROUTER_SETTINGS_ID } from './router.js';

/** Saves tried when the record changes between the read and the save. */
const SAVE_ATTEMPTS = 3;

const stateOf = (record) => ({ paused: record?.paused === true, changedAt: record?.changedAt || null });

const readRecord = ({ store, ownerId }) => store.readDoc(RECORDS, ROUTER_SETTINGS_ID, ownerId);

/** Whether the router is paused, and since when it stands as it does. No record means it runs. */
export const readSwitch = async (deps) => stateOf(await readRecord(deps));

/** Write the record over the version read, or make it the first time. False when another save got there first. */
async function saved({ store, ownerId }, current, next) {
  try {
    if (current) await store.replaceDocIfMatch(RECORDS, { ...current, ...next }, { partitionKey: ownerId });
    else await store.createDoc(RECORDS, { id: ROUTER_SETTINGS_ID, type: ROUTER_SETTINGS_ID, ownerId, ...next });
    return true;
  } catch (error) {
    if (isLostWriteRace(error)) return false;
    throw error;
  }
}

/**
 * Pause the router or let it run. A press that changes nothing writes
 * nothing. Answers the state and whether this call changed it, or null when
 * the record kept changing under it.
 *
 * @param {{ store: { readDoc: Function, createDoc: Function, replaceDocIfMatch: Function }, ownerId: string, now: () => Date }} deps
 * @param {boolean} paused
 */
export async function setPaused(deps, paused) {
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
    const current = await readRecord(deps);
    if (stateOf(current).paused === paused) return { state: stateOf(current), changed: false };
    const next = { paused, changedAt: deps.now().toISOString() };
    if (await saved(deps, current, next)) return { state: next, changed: true };
  }
  return null;
}
