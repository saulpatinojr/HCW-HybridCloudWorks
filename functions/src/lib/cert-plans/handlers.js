/**
 * cert-plans/handlers.js: GET cms/cert-plans, the old list of exam dates and
 * vouchers on Certifications. Nothing can be added, changed or deleted here
 * any more: the Cert tracker keeps them (lib/cert-tracker/carry-over.js).
 *
 * OWNER ONLY, and never an agent key (the route is not in
 * agent-content/admin-access.js). Every answer says `Cache-Control: private,
 * no-store`, and a failure is logged by its code.
 */
import { takenOverPlans } from '../cert-tracker/store.js';
import { errorResponse } from '../http/error-response.js';
import { CERT_PLANS_ROLE, storedExam, storedVoucher } from './fields.js';
import { listPlans } from './store.js';

const NO_STORE = 'private, no-store';
const withNoStore = (answer) => ({ ...answer, headers: { ...answer.headers, 'Cache-Control': NO_STORE } });

async function list(store) {
  const [exams, vouchers, taken] = await Promise.all([listPlans(store, 'exams'), listPlans(store, 'vouchers'), takenOverPlans(store)]);
  // `trackerId`: the Cert tracker's record that took this one over, or null.
  const present = (stored) => (doc) => ({ id: doc.id, ...stored(doc), trackerId: taken.get(doc.id) ?? null });
  return {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ok: true, exams: exams.map(present(storedExam)), vouchers: vouchers.map(present(storedVoucher)) }),
  };
}

/** @param {{ guard: { requireRole: Function }, store: object }} deps */
export function createCertPlanHandlers({ guard, store }) {
  return {
    list: async (request, context) => {
      const auth = await guard.requireRole(request, CERT_PLANS_ROLE);
      if (auth.error) return withNoStore(auth.error);
      try {
        return withNoStore(await list(store));
      } catch (error) {
        return withNoStore(errorResponse(context, 'Failed to read the exam dates and vouchers', error, 500, request));
      }
    },
  };
}
