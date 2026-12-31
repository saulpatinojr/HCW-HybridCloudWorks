/**
 * What the Cert tracker Page is doing (#2436, T3): the tab and record named
 * in the address, the open form, and the question on screen before typed
 * text is thrown away or a record is deleted. The data itself is
 * useTracker.js.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { resolveTab } from '@/components/admin/cert-tracker/tabs';
import { LINK_PARAMS } from '@/lib/itemLinks';
import { emptyForm, formFromItem, isDirty, payloadFromForm } from './trackerForm';

/** No form open. */
const NO_FORM = Object.freeze({ mode: null, form: null, original: null, editing: null });

/**
 * The open form. `mode` is null, 'new' or 'edit'. `editing` is the record an
 * edit was opened on, as it was then: { id, etag, certificationId }.
 */
function useOpenForm() {
  const [state, setState] = useState(NO_FORM);
  const { mode, form, original, editing } = state;
  const dirty = useMemo(() => Boolean(form) && isDirty(form, original), [form, original]);
  const begin = (nextMode, filled, item = null) =>
    setState({
      mode: nextMode,
      form: filled,
      original: filled,
      editing: item && { id: item.id, etag: item.etag, certificationId: item.certificationId },
    });
  return {
    mode,
    form,
    editing,
    dirty,
    begin,
    change: (next) => setState((now) => ({ ...now, form: next })),
    end: () => setState(NO_FORM),
  };
}

/**
 * The result dialog on screen, tied to the record it was opened on, so Back or
 * Forward to another record never shows it over that one.
 */
function useResultDialog(current) {
  const [open, setOpen] = useState(null); // { result: 'pass' | 'fail', id }
  return {
    result: open && open.id === current?.id ? open.result : null,
    askResult: (result) => setOpen({ result, id: current.id }),
    closeResult: () => setOpen(null),
  };
}

/** `?tab=` and `?tracker=<id>`: a link opens its record, once per id. */
function useTrackerAddress({ authReady, openRecord }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const linked = searchParams.get(LINK_PARAMS.tracker);
  const openedLink = useRef(null);
  useEffect(() => {
    if (!authReady || !linked || openedLink.current === linked) return;
    openedLink.current = linked;
    (async () => {
      await openRecord(linked);
    })();
  }, [authReady, linked, openRecord]);

  const setParam = (name, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(name, value);
    else next.delete(name);
    setSearchParams(next);
  };
  /** The address follows the record on screen, so a reload opens the same one. */
  const follow = (id) => {
    openedLink.current = id;
    setParam(LINK_PARAMS.tracker, id);
  };
  return {
    linked,
    follow,
    tab: resolveTab(searchParams.get('tab')),
    setTab: (id) => setParam('tab', id),
  };
}

/**
 * Back or Forward to another `?tracker=` while a form is open: the form is
 * ended first (asking when it has changes), so it is never left showing over
 * a different record. Worked out while drawing, when the link changes
 * (React's pattern for state that follows a value), not in an effect.
 */
function useFormFollowsLink({ linked, open, setAsking }) {
  const [seenLink, setSeenLink] = useState(linked);
  if (linked === seenLink) return;
  setSeenLink(linked);
  if (!linked || !open.mode || linked === open.editing?.id) return;
  if (open.dirty) setAsking({ next: () => {} });
  else open.end();
}

export function useTrackerDesk({ tracker, authReady }) {
  const open = useOpenForm();
  const address = useTrackerAddress({ authReady, openRecord: tracker.open });
  const resultDialog = useResultDialog(tracker.current);
  // The voucher a Vouchers or Portal checks row was opened at.
  const [voucherId, setVoucherId] = useState(null);
  const [asking, setAsking] = useState(null); // null | 'delete' | { next }
  useFormFollowsLink({ linked: address.linked, open, setAsking });

  const guard = (next) => (open.dirty ? setAsking({ next }) : next());

  const startNew = () =>
    guard(() => {
      tracker.clearErrors();
      tracker.close();
      address.follow(null);
      open.begin('new', emptyForm());
    });

  const startEdit = () => {
    tracker.clearErrors();
    // Back from the form, the record opens at its top again.
    setVoucherId(null);
    open.begin('edit', formFromItem(tracker.current), tracker.current);
  };

  const select = (id, atVoucher = null) =>
    guard(() => {
      open.end();
      setVoucherId(atVoucher);
      tracker.clearErrors();
      address.follow(id);
      tracker.open(id);
    });

  const submit = async () => {
    const { mode, form, editing } = open;
    const fields = payloadFromForm(form, editing, { keepsExam: tracker.keepsExam });
    const saved =
      mode === 'new' ? await tracker.create(fields) : await tracker.update(fields, editing);
    if (!saved) return;
    open.end();
    if (mode === 'new') address.follow(saved.item.id);
  };

  const confirmDelete = async () => {
    setAsking(null);
    if (await tracker.remove()) address.follow(null);
  };

  const confirmDiscard = () => {
    setAsking(null);
    open.end();
    asking.next();
  };

  const reloadLatest = () => {
    const id = tracker.current?.id;
    tracker.clearErrors();
    open.end();
    resultDialog.closeResult();
    if (id) tracker.open(id);
    tracker.reload();
  };

  return {
    tab: address.tab,
    setTab: address.setTab,
    mode: open.mode,
    form: open.form,
    changeForm: open.change,
    cancelForm: () => guard(open.end),
    ...resultDialog,
    voucherId,
    askDelete: () => setAsking('delete'),
    askingDelete: asking === 'delete',
    askingDiscard: Boolean(asking) && asking !== 'delete',
    stopAsking: () => setAsking(null),
    startNew,
    startEdit,
    select,
    submit,
    confirmDelete,
    confirmDiscard,
    reloadLatest,
  };
}
