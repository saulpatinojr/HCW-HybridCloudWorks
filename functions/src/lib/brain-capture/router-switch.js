/**
 * brain-capture/router-switch.js — the capture router's two switches (#2476,
 * Part A, slice one, step 4): one record in the owner's partition of the
 * brain's store, `capture-router`. `paused` is the kill switch. `readPages`
 * lets the router read a saved link's page (page-words.js) and is off until
 * the owner switches it on. The router reads the record before every capture
 * (router.js); only the owner's captures window writes it (window.js).
 */
import { RECORDS } from '../brain/model.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { ROUTER_SETTINGS_ID } from './router.js';

/** Saves tried when the record changes between the read and the save. */
const SAVE_ATTEMPTS = 3;

/** `changedAt` is when the router was last paused or resumed. */
const stateOf = (record) => ({
  paused: record?.paused === true,
  readPages: record?.readPages === true,
  changedAt: record?.changedAt || null,
});

const readRecord = ({ store, ownerId }) => store.readDoc(RECORDS, ROUTER_SETTINGS_ID, ownerId);

/** Whether the router is paused, since when it stands as it does, and whether it reads pages. No record means it runs and reads none. */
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
 * Turn one of the switches on or off. A press that changes nothing writes
 * nothing. Answers the state and whether this call changed it, or null when
 * the record kept changing under it.
 *
 * @param {{ store: { readDoc: Function, createDoc: Function, replaceDocIfMatch: Function }, ownerId: string, now: () => Date }} deps
 * @param {'paused'|'readPages'} name
 * @param {boolean} value
 */
export async function setSwitch(deps, name, value) {
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
    const current = await readRecord(deps);
    if (stateOf(current)[name] === value) return { state: stateOf(current), changed: false };
    const next = { [name]: value, ...(name === 'paused' && { changedAt: deps.now().toISOString() }) };
    if (await saved(deps, current, next)) return { state: stateOf({ ...current, ...next }), changed: true };
  }
  return null;
}
