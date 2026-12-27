/**
 * CustomSessionizeWidget: speaking engagements from the Sessionize API merged
 * with the published `speakerevents` snapshot (overrides, manual entries and
 * tombstones), rendering the newer of the deploy-time JSON and the live
 * publish. The loading is sessionizeFeed.js, the merge and the sections
 * sessionizeEvents.js, the geocoding sessionizeGeocode.js and one card
 * SessionCard.jsx; this file is the page's state. Dates, the upcoming rule and
 * the id-then-name match are lib/speakingEvents, shared with the admin hub
 * (ADR 0033, Spotlight slice).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { buttonVariants } from '@/components/ui/button';
import SessionCard from './SessionCard';
import { groupSessions } from './sessionizeEvents';
import { loadSessions } from './sessionizeFeed';
import { sessionView } from './sessionView';

export { loadSpeakingSnapshot } from './sessionizeFeed';

/**
 * True once the element is within 300px of the viewport, so nothing is
 * fetched for a widget nobody scrolls to. Fires once, then the observer
 * disconnects — no overhead after the initial load.
 */
function useNearViewport(ref) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

/** The full-size image, closed by Escape, a click outside or the button. */
function ImageLightbox({ src, onClose }) {
  const modalRef = useRef();
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const handleClickOutside = (event) => {
      if (modalRef.current && !modalRef.current.contains(event.target)) onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4 cursor-pointer"
      onClick={onClose}
    >
      <motion.div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.85, opacity: 0 }}
        transition={{ type: 'spring', damping: 20, stiffness: 300 }}
        className="relative max-w-2xl max-h-[85vh] cursor-default"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={src}
          alt="Event"
          className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl"
        />
        <button
          onClick={onClose}
          className="touch-target absolute -top-4 -right-4 text-white bg-black/70 hover:bg-black/90 rounded-full p-2 transition-colors"
          aria-label="Close image viewer"
        >
          <span className="material-symbols-outlined">close</span>
        </button>
      </motion.div>
    </motion.div>
  );
}

const GRID = 'grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3';

/** How many cards a year opens with: one row of three. */
const CARDS_SHOWN = 3;

/** One titled section of cards, the first row showing; nothing at all when it has no events. */
function SessionSection({ title, events, currentYear, expandedCard, setExpandedCard, onImage }) {
  const [all, setAll] = useState(false);
  if (events.length === 0) return null;
  const shown = all ? events : events.slice(0, CARDS_SHOWN);
  return (
    <div>
      <h3 className="type-card-title mt-0 mb-4 text-ink">{title}</h3>
      <div className={GRID}>
        {shown.map((session, index) => {
          const view = sessionView(session, index, currentYear);
          const isExpanded = expandedCard === view.key;
          return (
            <SessionCard
              key={view.key}
              view={view}
              isExpanded={isExpanded}
              onToggle={() => setExpandedCard(isExpanded ? null : view.key)}
              onImage={onImage}
            />
          );
        })}
      </div>
      {events.length > CARDS_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={`${buttonVariants({ variant: 'outline', size: 'lg' })} mt-6 text-ink`}
        >
          {all ? 'Show fewer' : `Show all ${events.length} from ${title}`}
        </button>
      )}
    </div>
  );
}

/** The shape of three cards while they load. Its words are for a screen reader. */
function LoadingSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading the sessions…</span>
      <div className={GRID} aria-hidden="true">
        {[1, 2, 3].map((card) => (
          <div key={card} className="flex h-56 gap-4 rounded-xl border bg-card p-6">
            <div className="size-24 shrink-0 rounded-lg bg-mid" />
            <div className="grow space-y-3">
              <div className="h-5 w-3/4 rounded-sm bg-mid" />
              <div className="h-4 w-1/2 rounded-sm bg-mid" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Past talks read newest first; `groupSessions` hands them over oldest first. */
const newestFirst = (events) => [...events].reverse();

const CustomSessionizeWidget = ({ speakerId: speakerIdProp = null }) => {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedImage, setSelectedImage] = useState(null);
  const [expandedCard, setExpandedCard] = useState(null);
  const containerRef = useRef();
  const isInView = useNearViewport(containerRef);
  const closeImage = useCallback(() => setSelectedImage(null), []);

  useEffect(() => {
    if (!isInView) return; // Don't fetch until widget is near the viewport
    loadSessions(speakerIdProp)
      .then(setSessions)
      .catch((err) => {
        setError('The sessions could not be loaded just now.');
        console.error('API error:', err);
      })
      .finally(() => setLoading(false));
  }, [speakerIdProp, isInView]);

  // `groups.year` is the year the page treats as current: the calendar year
  // from 1 February, and still the year before through January (#1777).
  const groups = groupSessions(sessions, new Date());
  const currentYear = groups.year;
  const sectionProps = { currentYear, expandedCard, setExpandedCard, onImage: setSelectedImage };

  const sections = [
    { title: 'Coming soon', events: groups.comingSoon },
    { title: String(currentYear + 1), events: newestFirst(groups.newYear) },
    { title: String(currentYear), events: newestFirst(groups.thisYear) },
    { title: String(currentYear - 1), events: newestFirst(groups.lastYear) },
  ];
  const plainLine = error || (sessions.length === 0 ? 'No speaking engagements found.' : null);

  return (
    <div ref={containerRef} className="flex flex-col gap-10">
      {loading && <LoadingSkeleton />}
      {!loading && plainLine && (
        <p role="status" className="m-0 rounded-xl bg-low p-6 text-ink-2">
          {plainLine}
        </p>
      )}
      {!loading &&
        !plainLine &&
        sections.map((section) => (
          <SessionSection key={section.title} {...section} {...sectionProps} />
        ))}

      <MotionConfig reducedMotion="user">
        <AnimatePresence>
          {selectedImage && <ImageLightbox src={selectedImage} onClose={closeImage} />}
        </AnimatePresence>
      </MotionConfig>
    </div>
  );
};

export default CustomSessionizeWidget;
