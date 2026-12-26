/**
 * Which views a certification has, and which one the window shows.
 *
 * Owner decision 2026-12-26. A certification's Evidence and Prerequisites
 * are offered only when there is something behind them: the Document icon
 * when it has public evidence, the Award icon when it lists a prerequisite
 * the page shows. The window that holds them shows only the views that
 * exist. The badge is a window of its own (the picture and nothing else),
 * and a certification with neither view has only that.
 */

/** The prerequisites of `cert` that the page shows, in the owner's order. */
export function shownPrerequisites(cert, certs) {
  const byId = new Map(certs.map((item) => [item.id, item]));
  return (cert.prerequisites || []).map((id) => byId.get(id)).filter(Boolean);
}

/** The views this certification has something to show on, in the window's order. */
export function viewsOf(cert, certs) {
  const views = [];
  if ((cert.evidence || []).length > 0) views.push('evidence');
  if (shownPrerequisites(cert, certs).length > 0) views.push('prerequisites');
  return views;
}

/**
 * The view the window shows for what the address asked. The asked view when
 * the certification has it; its other view when the address names one it
 * lacks (an old link, or evidence since made private); otherwise the badge.
 */
export function shownView(cert, certs, asked) {
  const views = viewsOf(cert, certs);
  if (views.includes(asked)) return asked;
  return asked !== 'badge' && views.length > 0 ? views[0] : 'badge';
}

/** Where following a certification leads: its first view when it has one, else its badge. */
export const landingView = (cert, certs) => viewsOf(cert, certs)[0] || 'badge';
