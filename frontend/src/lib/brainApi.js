import { getJSON, postJSON, sendJSON } from '@/lib/api';
const path = (action, params = {}) => {
  const query = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [k, String(v)])
  );
  return `cms/brain/${action}${query.size ? `?${query}` : ''}`;
};
export const brainApi = {
  status: () => getJSON(path('status')),
  list: (params) => getJSON(path('items', params)),
  get: (id) => getJSON(path(`items/${encodeURIComponent(id)}`)),
  save: (item, version, mutationId) => postJSON(path('items'), { item, version, mutationId }),
  history: (id, before) => getJSON(path(`history/${encodeURIComponent(id)}`, { before })),
  search: (params = {}) => postJSON(path('search'), params),
  graph: (params) => getJSON(path('graph', params)),
  reindex: () => postJSON(path('reindex'), {}),
  ask: (question, mode, contextId) => postJSON(path('ask'), { question, mode, contextId }),
  context: (contentId) => getJSON(path('context', { contentId })),
  draft: (id, fields, requestId) =>
    postJSON(path(`draft/${encodeURIComponent(id)}`), { fields, requestId }),
};
/** The Bee view (ADR 0058). `decide` takes keep, dismiss or restore. */
export const beeApi = {
  overview: () => getJSON(path('bee')),
  waiting: (cursor) => getJSON(path('bee/waiting', { cursor })),
  conversation: (id) => getJSON(path(`bee/conversations/${encodeURIComponent(id)}`)),
  decideConversation: (id, action, fields) =>
    postJSON(path(`bee/conversations/${encodeURIComponent(id)}`), { ...fields, action }),
  decideVoiceNote: (id, action) =>
    postJSON(path(`bee/voice-notes/${encodeURIComponent(id)}`), { action }),
  saveHoldWords: (words) => sendJSON(path('bee/hold-words'), 'PUT', { words }),
  collect: () => postJSON(path('bee/collect'), {}),
  erase: (id) => postJSON(path(`bee/erase/${encodeURIComponent(id)}`), {}),
};
/** The captures window (#2476): what agent keys sent, what became of it, and the router's pause. */
export const captureApi = {
  overview: () => getJSON(path('captures')),
  setPaused: (paused) => sendJSON(path('captures/router'), 'PUT', { paused }),
  setReadPages: (readPages) => sendJSON(path('captures/router'), 'PUT', { readPages }),
  rescue: (receiptId) => postJSON(path(`captures/${encodeURIComponent(receiptId)}/rescue`), {}),
  makeNote: (receiptId, tags) =>
    postJSON(path(`captures/${encodeURIComponent(receiptId)}/note`), { tags }),
  routeAgain: (receiptId) => postJSON(path(`captures/${encodeURIComponent(receiptId)}/route`), {}),
};
