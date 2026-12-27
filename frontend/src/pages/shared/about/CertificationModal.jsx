/**
 * A certification's two windows, over the Certifications page (#842, widened
 * 2026-12-26).
 *
 * The badge window is the badge's picture and nothing else, every badge drawn
 * in the same square frame. The other window is for what stands behind the
 * certification: Evidence (CertificationEvidence.jsx) and Prerequisites
 * (CertificationPrerequisites.jsx), with an icon for each view the
 * certification has and none for one it lacks, and after them a Badge icon
 * that opens the badge window (shown when the certification has a badge
 * picture). A certification with neither view has only its badge window
 * (certificationViews.js; owner decisions 2026-12-26). The page's address
 * names the certification and the view
 * (certificationLinks.js), so following a prerequisite changes what the
 * window shows, and Back returns.
 *
 * Closed by its button, a click outside or Escape. While open, Tab stays
 * inside it, and closing gives focus back to what opened it. One limit: while
 * focus is inside a PDF's own viewer, the browser keeps the keys there, so
 * Escape closes the window only after focus is back on the page.
 */
import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { motion } from 'framer-motion';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { certDates } from './certificationDates';
import { certificationHref } from './certificationLinks';
import CertificationEvidence from './CertificationEvidence';
import CertificationPrerequisites from './CertificationPrerequisites';
import { shownView, viewsOf } from './certificationViews';

const TABS = [
  { view: 'evidence', icon: 'description', label: 'Evidence' },
  { view: 'prerequisites', icon: 'workspace_premium', label: 'Prerequisites' },
];

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, iframe, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside the window: past the last stop it goes to the first, and back the other way. */
function keepTabInside(event, panelElement) {
  const items = [...panelElement.querySelectorAll(FOCUSABLE)];
  // Where focus is among the window's stops; -1 for the heading (which takes
  // focus on opening but is not a stop) or anything outside.
  const at = items.indexOf(document.activeElement);
  const wraps = event.shiftKey ? at <= 0 : at === -1 || at === items.length - 1;
  if (items.length === 0 || !wraps) return;
  event.preventDefault();
  items[event.shiftKey ? items.length - 1 : 0].focus();
}

/** Escape closes; Tab stays inside the window; focus returns to the opener on close. */
function useDialogKeys(panel, open, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'Tab' && panel.current) keepTabInside(event, panel.current);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    };
  }, [panel, open, onClose]);
}

/** The badge, the same size whatever the picture's own size or shape: one square frame, the whole picture inside it. */
function Badge({ cert }) {
  if (!cert.image_url) {
    return (
      <p className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">
        This certification has no badge image.
      </p>
    );
  }
  return (
    <div className="mx-auto flex aspect-square w-full max-w-[min(22rem,60vh)] items-center justify-center rounded-xl bg-slate-50 p-6 dark:bg-slate-800/60">
      <img
        src={resolveMediaUrl(cert.image_url)}
        alt={`${cert.name} badge`}
        className="h-full w-full object-contain"
      />
    </div>
  );
}

/** The badge window's icon, shown after the views' icons. The badge is a window of its own, not a view. */
const BADGE_TAB = { view: 'badge', icon: 'verified', label: 'Badge' };

const TAB_CLASS =
  'inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue';
const TAB_CURRENT = 'border-accent-blue bg-accent-blue/10 text-slate-900 dark:text-white';
const TAB_OTHER =
  'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-accent-blue';

/**
 * One icon for each view the certification has, none for a view with nothing
 * to show, then the Badge icon when there is a badge picture to open.
 */
function Tabs({ cert, view, views }) {
  const tabs = TABS.filter((tab) => views.includes(tab.view));
  if (cert.image_url) tabs.push(BADGE_TAB);
  return (
    <nav aria-label="Views of this certification" className="flex flex-wrap gap-2">
      {tabs.map((tab) => {
        const current = tab.view === view;
        return (
          <Link
            key={tab.view}
            to={certificationHref(cert.id, tab.view)}
            replace
            aria-current={current ? 'page' : undefined}
            className={`${TAB_CLASS} ${current ? TAB_CURRENT : TAB_OTHER}`}
          >
            <span className="material-symbols-outlined icon-16" aria-hidden="true">
              {tab.icon}
            </span>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

const TITLES = { evidence: 'Evidence', prerequisites: 'Prerequisites' };

/** The window's heading: the view's title and the certification, or what is happening instead. */
function windowTitle(cert, view, loading) {
  if (cert) return `${TITLES[view] ? `${TITLES[view]}: ` : ''}${cert.name}`;
  return loading ? 'Opening the certification…' : 'Certification not found';
}

function Body({ cert, view, certs }) {
  if (view === 'evidence') return <CertificationEvidence key={cert.id} cert={cert} />;
  if (view === 'prerequisites') return <CertificationPrerequisites cert={cert} certs={certs} />;
  return <Badge cert={cert} />;
}

/**
 * @param {object} props
 * @param {{ id: string, view: string } | null} props.link what the address asks for; null closes the window
 * @param {object[]} props.certs the certifications the page shows
 * @param {boolean} props.loading the list is still being read
 * @param {() => void} props.onClose
 */
export default function CertificationModal({ link, certs, loading, onClose }) {
  const panel = useRef(null);
  const heading = useRef(null);
  const open = Boolean(link);
  useDialogKeys(panel, open, onClose);

  const cert = open ? certs.find((item) => item.id === link.id) : null;
  // What the address asks for, held to what the certification has: a view it
  // lacks is not shown, and with neither view the window is the badge's.
  const view = cert ? shownView(cert, certs, link.view) : 'badge';
  const views = cert ? viewsOf(cert, certs) : [];
  const badgeOnly = Boolean(cert) && view === 'badge';
  // Each certification, and each view, starts with focus on the window's heading.
  useEffect(() => {
    if (open) heading.current?.focus();
  }, [open, cert?.id, view]);

  if (!open) return null;
  const dates = cert ? certDates(cert) : null;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex cursor-pointer items-end justify-center bg-black/80 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="certification-window-title"
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        transition={{ type: 'spring', damping: 24, stiffness: 300 }}
        className={`relative flex max-h-[92vh] w-full cursor-default flex-col overflow-hidden rounded-t-xl bg-white text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-white sm:rounded-xl ${
          badgeOnly ? 'sm:max-w-md' : 'sm:max-w-3xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="space-y-3 border-b border-slate-200 p-4 pr-16 dark:border-slate-700">
          <div>
            <h2
              id="certification-window-title"
              ref={heading}
              tabIndex={-1}
              className="break-words text-base font-bold outline-none"
            >
              {windowTitle(cert, view, loading)}
            </h2>
            {cert && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {[cert.issuer, cert.code, `${dates.dateLabel}: ${dates.dateValue}`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
          {cert && !badgeOnly && <Tabs cert={cert} view={view} views={views} />}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {cert && <Body cert={cert} view={view} certs={certs} />}
          {!cert && !loading && (
            <p role="alert" className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">
              This certification is not on the list. It may have been removed, or the link may be
              wrong.
            </p>
          )}
          {!cert && loading && (
            <p
              role="status"
              className="py-8 text-center text-sm text-slate-600 dark:text-slate-300"
            >
              Reading the certification list…
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="touch-target absolute right-3 top-3 rounded-full bg-black/70 p-2 text-white transition-colors hover:bg-black/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue"
          aria-label="Close"
        >
          <span className="material-symbols-outlined block" aria-hidden="true">
            close
          </span>
        </button>
      </motion.div>
    </motion.div>
  );
}
