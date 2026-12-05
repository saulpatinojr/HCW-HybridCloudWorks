/**
 * One Forge Studio session (ADR 0033 §7 slice 2): the brief, the content
 * document it becomes, the forge job that writes the first draft, the AI
 * actions over the draft text, and the saves. Held at page level so the
 * four workspace tabs read and write the same state; `?contentId=` on the
 * URL names the document so a reload comes back to it.
 *
 * Three modules behind this hook, each pure enough to test alone:
 *   forgeSessionReducer.js   the state and every transition over it
 *   forgeJobs.js             the server calls, one route or one job each
 *   forgeSessionActions.js   the operations, sequencing the two above
 *
 * The hook wires them: a reducer for the state, a `ctx` the operations read
 * the session through, and one stable callback per operation.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import * as ops from './forgeSessionActions';
import { forgeSessionReducer, hasUnsavedWork, initialState, isDirty } from './forgeSessionReducer';

export { FORGE_JOB_MAX_WAIT_MS, describeJob } from './forgeJobs';
export { textOf } from './forgeSessionReducer';

/**
 * @param {object} options
 * @param {string} [options.address] the id `?contentId=` names now. When it is
 *   given, the session follows it: it opens that document on arrival and
 *   whenever it changes (Open, Back, Forward), unless that would replace work
 *   not yet saved (see followAddress in forgeSessionActions.js).
 * @param {boolean} [options.enabled] false until the page may call the API
 * @param {string} [options.initialContentId] the id to start on, when the
 *   caller does not follow the URL (none by default)
 * @param {(id: string) => void} [options.onContentId] mirror the id to the URL
 */
export function useForgeSession({
  address,
  enabled = true,
  // A session that follows the URL starts on no document: the URL's document
  // is read by followAddress, and until it is shown the session must not
  // carry its id, or a Save or Generate made while it is held back would
  // write onto that document (#2064).
  initialContentId = '',
  onContentId,
} = {}) {
  const [state, dispatch] = useReducer(forgeSessionReducer, initialContentId, initialState);

  // The operations read the session as it stands through refs, so each
  // callback below is created once rather than on every keystroke. The refs
  // move in a layout effect, inside the commit that renders the state: a
  // passive effect runs after paint, and a document that arrived from a read
  // was on screen while `ctx.get()` still held the session without it, so a
  // click in that gap sent nothing (#1072). This page is never pre-rendered,
  // so the server-render warning a layout effect carries does not arise.
  const stateRef = useRef(state);
  const onContentIdRef = useRef(onContentId);
  const addressRef = useRef(address);
  useLayoutEffect(() => {
    stateRef.current = state;
    onContentIdRef.current = onContentId;
    addressRef.current = address;
  });

  const ctx = useMemo(
    () => ({
      dispatch,
      get: () => stateRef.current,
      onContentId: (id) => onContentIdRef.current?.(id),
      address: () => addressRef.current || '',
      reads: { latest: 0, session: 0 },
    }),
    []
  );

  // Follow the URL (#2064). This runs again when the URL changes, when the
  // work on screen becomes saved or unsaved, when an operation starts or
  // ends, and when the wait for a document changes. followAddress does
  // nothing when none of that calls for a read, so it never loops.
  const unsaved = hasUnsavedWork(state);
  const busy = Boolean(state.busy);
  const following = address !== undefined;
  useEffect(() => {
    if (!enabled || !following) return;
    ops.followAddress(ctx, address);
  }, [ctx, enabled, following, address, unsaved, busy, state.opening]);

  const start = useCallback((mode, extras) => ops.start(ctx, mode, extras), [ctx]);
  const setTitle = useCallback((title) => dispatch({ type: 'setTitle', title }), []);
  const setBrief = useCallback((field, value) => dispatch({ type: 'setBrief', field, value }), []);
  const setBriefFields = useCallback((fields) => dispatch({ type: 'setBriefFields', fields }), []);
  const setText = useCallback((field, value) => dispatch({ type: 'setText', field, value }), []);
  const clearMessages = useCallback(() => dispatch({ type: 'clearMessages' }), []);
  const loadDoc = useCallback((contentId) => ops.loadDoc(ctx, contentId), [ctx]);
  const saveAsDraft = useCallback((options) => ops.saveAsDraft(ctx, options), [ctx]);
  const generate = useCallback((options) => ops.generate(ctx, options), [ctx]);
  const assist = useCallback((action, input) => ops.assist(ctx, action, input), [ctx]);
  const clearAssist = useCallback(() => dispatch({ type: 'clearAssist' }), []);
  const save = useCallback(() => ops.save(ctx), [ctx]);
  const sendToReview = useCallback(() => ops.sendToReview(ctx), [ctx]);
  const reset = useCallback(() => ops.reset(ctx), [ctx]);
  const discardAndOpen = useCallback(() => ops.discardAndOpen(ctx), [ctx]);

  return {
    ...state,
    dirty: isDirty(state),
    unsaved,
    discardAndOpen,
    start,
    setTitle,
    setBrief,
    setBriefFields,
    setText,
    clearMessages,
    loadDoc,
    saveAsDraft,
    generate,
    assist,
    clearAssist,
    save,
    sendToReview,
    reset,
  };
}
