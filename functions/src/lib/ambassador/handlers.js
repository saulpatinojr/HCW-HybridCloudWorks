/**
 * Ambassador HTTP handlers (ADR 0033 §4): programs, applications, evidence,
 * import and readiness over the one ambassador container.
 *
 * Every handler is guarded (steps.js): role first, then the body, then one
 * place a Cosmos failure is named. The three document kinds share one
 * create, one patch and one delete shape, parameterised by the validator
 * and the audit row; what differs per kind — a program check on an
 * application, the status machine on a patch — lives in applications.js and
 * evidence.js. Roles: editor reads and writes, publisher deletes,
 * super_admin changes program settings (roles.js).
 */
import { randomUUID } from 'node:crypto';
import { createFileDownload } from './files.js';
import { createApplication, listApplications, patchApplication } from './applications.js';
import {
  createEvidence,
  evidenceAnswer,
  importEvidence,
  listEvidence,
  listImportSources,
} from './evidence.js';
import { dropRecordOwned, withLiveSource } from './live-source.js';
import { CONTAINER } from './model.js';
import { programsWithState, readProgramWithState } from './lifecycle.js';
import { programAnswer } from './program-technologies.js';
import { computeReadiness, readinessPeriod } from './readiness.js';
import {
  checkParentProgram,
  createContext,
  deleteHandler,
  guardedHandler,
  json,
  KINDS,
  loadCreate,
  patchHandler,
  stamped,
} from './steps.js';
import { str } from './fields.js';

export { isNotProvisioned } from './steps.js';

// ── programs ──────────────────────────────────────────────────────────────────

/**
 * GET cms/ambassador/programs — every program (disabled included), seeded on
 * first read. Each is answered with its `technologies` as a list, empty for a
 * program that names none (programAnswer), and with its state worked out
 * from its application: `membership`, and `membershipStatus` for the state
 * alone (lifecycle.js).
 */
async function listPrograms(ctx) {
  const [programs, applications] = await Promise.all([
    ctx.listPrograms(),
    ctx.listKind('application'),
  ]);
  const items = programsWithState(programs, applications, ctx.today()).map(programAnswer);
  return json(200, { success: true, items, total: items.length });
}

/** One saved program as the routes answer it: its technologies as a list, its state worked out. */
async function savedProgramAnswer(program, ctx) {
  const applications = await ctx.listKind('application');
  return programAnswer(programsWithState([program], applications, ctx.today())[0]);
}

const programDefaults = () => ({
  enabled: true,
  eligibility: [],
  criteria: [],
  requirements: [],
  recommendedActivities: [],
  applicationWindow: { opens: null, closes: null, note: '' },
  reminders: { daysBeforeDeadline: 14, daysBeforeRenewal: 30 },
  customFields: [],
  technologies: [],
});

/** POST cms/ambassador/programs — super_admin: program settings are the catalogue. */
async function createProgram(ctx, request, auth) {
  const loaded = await loadCreate(ctx, request, KINDS.program);
  if (loaded.error) return loaded.error;
  const badParent = await checkParentProgram(ctx, loaded.value);
  if (badParent) return badParent;
  const existing = await ctx.listPrograms();
  const doc = stamped(ctx, KINDS.program, {
    ...programDefaults(),
    order: existing.length + 1,
    ...loaded.value,
  });
  await ctx.store.upsertDoc(CONTAINER, doc);
  await ctx.audit('ambassador_program_created', auth, request, {
    programId: doc.id,
    name: doc.name,
  });
  return json(200, { success: true, id: doc.id, item: await savedProgramAnswer(doc, ctx) });
}

// ── readiness ─────────────────────────────────────────────────────────────────

/**
 * GET cms/ambassador/readiness/{programId}?period=
 *
 * With no `period` the twelve months ending today are scored, or the calendar
 * year for a program scored in credits; `period=all`
 * reads every date, as this route did before that default; a year (`2026`)
 * or a range (`2026-01-01..2026-06-30`) scores those dates.
 */
async function readiness(ctx, request, auth) {
  const programId = str(request.params?.programId, 200);
  if (!programId) return json(400, { error: 'programId required' });
  const program = await ctx.readKind('program', programId);
  if (!program) return json(404, { error: `Program ${programId} not found` });
  const period = readinessPeriod(request.query?.get?.('period'));
  // Scored on what each linked row's record says now (live-source.js).
  const evidence = await withLiveSource(ctx, await ctx.listKind('evidence'), auth.user);
  const parent = await readProgramWithState(ctx, program.parentProgramId);
  return json(200, {
    success: true,
    readiness: computeReadiness(program, evidence, { period, today: ctx.today(), parent }),
  });
}

// ── the factory ───────────────────────────────────────────────────────────────

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, readDoc: Function, upsertDoc: Function, patchDoc: Function }} deps.store
 * @param {{ readBlobForDelivery: Function }|null} [deps.storage] blob storage for the private file download
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 * @param {{ error?: Function, warn?: Function }} [deps.log]
 * @param {((entry: object) => unknown)|null} [deps.auditDenial] where a refused agent key is written down
 */
export function createAmbassadorHandlers({
  guard,
  store,
  storage = null,
  now = () => new Date(),
  uuid = randomUUID,
  log = console,
  auditDenial = null,
}) {
  const ctx = createContext({ store, now, uuid, log, auditDenial });
  const guarded = (role, name, fn) => guardedHandler({ guard, ctx }, role, name, fn);
  return {
    /** GET cms/ambassador/files/{container}/{*blobPath} — a privately stored file, as a download. */
    downloadFile: guarded('editor', 'download file', createFileDownload({ storage })),
    listPrograms: guarded('editor', 'list programs', listPrograms),
    createProgram: guarded('super_admin', 'create program', createProgram),
    /** `enabled:false` disables; nothing here deletes. */
    patchProgram: guarded(
      'super_admin',
      'update program',
      patchHandler(KINDS.program, {
        action: 'ambassador_program_updated',
        details: ({ id, updates }) => ({ programId: id, fields: Object.keys(updates) }),
        check: (ctx, { id, updates }) => checkParentProgram(ctx, updates, id),
        answer: savedProgramAnswer,
      })
    ),
    /** Soft; disable is the usual path. */
    deleteProgram: guarded(
      'publisher',
      'delete program',
      deleteHandler(KINDS.program, {
        action: 'ambassador_program_deleted',
        details: ({ id, existing }) => ({ programId: id, name: existing.name }),
        extra: { enabled: false },
      })
    ),

    listApplications: guarded('editor', 'list applications', listApplications),
    createApplication: guarded('editor', 'create application', createApplication),
    patchApplication: guarded('editor', 'update application', patchApplication),
    deleteApplication: guarded(
      'publisher',
      'delete application',
      deleteHandler(KINDS.application, {
        action: 'ambassador_application_deleted',
        details: ({ id, existing }) => ({ applicationId: id, programId: existing.programId }),
      })
    ),

    listEvidence: guarded('editor', 'list evidence', listEvidence),
    createEvidence: guarded('editor', 'create evidence', createEvidence),
    patchEvidence: guarded(
      'editor',
      'update evidence',
      patchHandler(KINDS.evidence, {
        action: 'ambassador_evidence_updated',
        details: ({ id, updates }) => ({ evidenceId: id, fields: Object.keys(updates) }),
        // On a linked row the record's facts are not saved (live-source.js).
        check: dropRecordOwned,
        answer: evidenceAnswer,
      })
    ),
    deleteEvidence: guarded(
      'publisher',
      'delete evidence',
      deleteHandler(KINDS.evidence, {
        action: 'ambassador_evidence_deleted',
        details: ({ id, existing }) => ({ evidenceId: id, sourceModule: existing.sourceModule }),
      })
    ),
    importEvidence: guarded('editor', 'import evidence', importEvidence),
    listImportSources: guarded('editor', 'list import sources', listImportSources),

    readiness: guarded('editor', 'compute readiness', readiness),
  };
}
