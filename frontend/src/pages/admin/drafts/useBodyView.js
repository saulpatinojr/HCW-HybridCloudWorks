/** The body and its preview side by side, or one of them alone; remembered in this browser. */
import { useState } from 'react';

const VIEW_KEY = 'hcw.drafts.bodyView';
const VIEWS = ['both', 'body', 'preview'];

function readView() {
  try {
    const kept = window.localStorage.getItem(VIEW_KEY);
    return VIEWS.includes(kept) ? kept : 'both';
  } catch {
    return 'both';
  }
}

export function useBodyView() {
  const [view, setView] = useState(readView);
  const choose = (next) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // A browser that keeps nothing still shows the view chosen, until the page is left.
    }
  };
  return [view, choose];
}
