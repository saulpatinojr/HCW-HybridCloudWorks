/**
 * The owner's exam dates and vouchers (GET cms/cert-plans), and the writes
 * that change them. `missing` is true while the server is older than the
 * page and has no such route: the page then says what waits for the server.
 */
import { useCallback } from 'react';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { getJSON, postJSON, sendJSON } from '@/lib/api';

const EMPTY = Object.freeze({ exams: [], vouchers: [], missing: false });
const ROUTE = 'cms/cert-plans';

async function load() {
  try {
    const res = await getJSON(ROUTE);
    return { exams: res?.exams || [], vouchers: res?.vouchers || [], missing: false };
  } catch (error) {
    if (error?.status === 404) return { ...EMPTY, missing: true };
    throw error;
  }
}

const describeError = (error) => error?.message || 'The exam dates could not be read.';

export default function usePlans(enabled = true) {
  const { data, ...read } = useGuardedLoad(load, { enabled, empty: EMPTY, describeError });
  return { ...data, ...read };
}

/** Said wherever exams and vouchers would be, until the server has been updated. */
export const SERVER_WAITS =
  'Exam dates and vouchers start working after the next server deploy. Everything else here works now.';

const one = (type, id) => `${ROUTE}/${type}/${encodeURIComponent(id)}`;

/** Saves a new record, or an open one at the version it was opened at. */
export const savePlan = (type, record, fields) =>
  record
    ? sendJSON(one(type, record.id), 'PUT', { fields, etag: record.etag })
    : postJSON(`${ROUTE}/${type}`, { fields });

export const deletePlan = (type, record) =>
  sendJSON(one(type, record.id), 'DELETE', { etag: record.etag });

/** The owner's certifications by name, for a form's list. */
export function useCertNames(enabled) {
  const read = useCallback(async () => {
    const res = await getJSON('cms/certifications');
    return (res?.items || [])
      .map(({ id, name }) => ({ id, name: String(name || '') }))
      .filter((cert) => cert.name)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, []);
  return useGuardedLoad(read, { enabled, empty: NOTHING_YET, describeError }).data;
}
const NOTHING_YET = Object.freeze([]);
