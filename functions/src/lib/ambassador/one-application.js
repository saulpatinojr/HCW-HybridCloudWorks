/**
 * Which program an application may belong to: one that exists, whose parent
 * membership (if it has one) is held, and that has no application yet.
 * The application routes (applications.js) ask here before they write.
 */
import { isAlreadyExists } from '../cosmos-precondition.js';
import { CONTAINER, programGate } from './model.js';
import { readProgramWithState } from './lifecycle.js';
import { byUpdatedDesc, json } from './steps.js';

/**
 * An application for a program additional to another (a role open only to
 * the parent's members) may start only while the parent's membership is
 * held: the 409 to answer otherwise, saying what opens it, or null.
 */
async function parentLocked(ctx, program) {
  if (!program.parentProgramId) return null;
  const parent = await readProgramWithState(ctx, program.parentProgramId);
  const gate = programGate(program, parent);
  if (gate.unlocked) return null;
  const parentName = gate.parent.name || program.parentProgramId;
  return json(409, {
    code: 'PARENT_NOT_ACTIVE',
    error: `${program.name} is additional to ${parentName}: that membership has to be held first. It becomes Active when its own application is set to Accepted.`,
    parentProgramId: program.parentProgramId,
  });
}

/** How many deleted applications of one program are stepped over to find a free id. */
const MAX_ID_TRIES = 100;

/**
 * ONE APPLICATION PER PROGRAM (owner instruction 2026-12-23): the 409 for a
 * second one, naming the first so the page can open it. One application
 * carries a program through every cycle (renewal, a refusal and a new try),
 * so a second would only split its papers and history.
 */
export const applicationExists = (programName, applicationId) =>
  json(409, {
    code: 'APPLICATION_EXISTS',
    error: `${programName} already has an application. Open that one: a program has one application, and it carries on through every renewal.`,
    applicationId,
  });

/** The stored application of a program, other than `exceptId`, or null. */
async function applicationOf(ctx, programId, exceptId = null) {
  const rows = await ctx.listKind('application');
  return (
    rows.filter((a) => a.programId === programId && a.id !== exceptId).sort(byUpdatedDesc)[0] ??
    null
  );
}

/**
 * May this program take an application (a new one, or `exceptId` moved to it)?
 * `{ program }` when it may, or `{ refusal }`: it does not exist, it is
 * locked, or it has its application already.
 */
export async function openProgram(ctx, programId, exceptId = null) {
  const program = await ctx.readKind('program', programId);
  if (!program) return { refusal: json(400, { error: `Unknown programId ${programId}` }) };
  const locked = await parentLocked(ctx, program);
  if (locked) return { refusal: locked };
  const held = await applicationOf(ctx, program.id, exceptId);
  return held ? { refusal: applicationExists(program.name, held.id) } : { program };
}

/**
 * Write a new application under an id made from its program, create-only, so
 * two requests at the same instant meet at the same id and one is refused by
 * the database. An id held by a deleted application, or by one since moved to
 * another program, is passed over for the next number. Answers the id of the
 * application that was there first, or null when this one was written.
 */
export async function createOnce(ctx, doc) {
  const base = `application-for-${doc.programId.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  for (let n = 1; n <= MAX_ID_TRIES; n += 1) {
    doc.id = n === 1 ? base : `${base}-${n}`;
    try {
      await ctx.store.createDoc(CONTAINER, doc);
      return null;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
    const holder = await ctx.readKind('application', doc.id);
    if (holder?.programId === doc.programId) return holder.id;
  }
  throw new Error('no free application id');
}
