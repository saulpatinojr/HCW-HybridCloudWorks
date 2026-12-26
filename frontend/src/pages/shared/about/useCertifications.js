/**
 * The certification registry's data (#842): loaded as soon as the
 * Certifications page opens (`eager`), normalised, grouped by issuer in each issuer's order,
 * with the expanded flag of each group. Moved out of AboutPage.jsx on
 * 2026-10-04 unchanged; the rules it applies are in certificationSorting.js.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePrerenderedData } from '@/hooks/prerenderData';
import { CERTIFICATIONS_SNAPSHOT_KEY, listToShow } from '@/lib/certificationsPage';
import { fetchPublicSnapshot } from '@/lib/publicApi';
import { loadStaticSnapshot } from '@/lib/publicData';
import { newerSnapshot } from '@/lib/speakingEvents';
import { normalizeCertification } from './certifications';
import { classifyMicrosoft, featuredFirst, groupByIssuer } from './certificationSorting';

/** The rows the page shows, featured first, from a list as published. */
export function rowsToShow(rawItems) {
  const items = Array.isArray(rawItems) ? rawItems : [];
  const certItems = items
    .filter((item) => item && typeof item === 'object')
    .map((d) => normalizeCertification(d))
    .filter((cert) => cert.display === true)
    .map(classifyMicrosoft);
  certItems.sort(featuredFirst);
  return certItems;
}

/**
 * The list to show after reading it in the browser: the newer of the
 * deploy-time JSON and the live published snapshot, so Publish snapshot has
 * an effect before the next deploy (ADR 0033 §1); either read failing
 * leaves the other. On a page that was built with the list (`built`), what
 * was read takes its place unless it is older or empty (`listToShow`).
 */
async function loadCertifications(built) {
  const [staticDoc, liveDoc] = await Promise.all([
    loadStaticSnapshot('certifications'),
    fetchPublicSnapshot('certifications').catch(() => null),
  ]);
  return rowsToShow(listToShow(built, newerSnapshot(staticDoc, liveDoc))?.items);
}

/** Every issuer's group closed, as the page starts. */
const allClosed = (certItems) => Object.fromEntries(certItems.map((cert) => [cert.issuer, false]));

/**
 * A ref for a section, and whether that section has come within 200px of
 * the screen. It turns true once and stays true.
 */
function useNearScreen() {
  const ref = useRef(null);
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
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, near];
}

/**
 * `sectionRef` goes on the registry section. With `eager` true, as the
 * Certifications page passes it, the list is read at once; without it,
 * nothing is fetched until the section is within 200px of the viewport.
 */
export function useCertifications({ eager = false } = {}) {
  // The list the page was built with, when it was (the Certifications page,
  // opened by its address): drawn at once, with no "loading" state, and the
  // same on the server and in the browser's first draw.
  const built = usePrerenderedData(CERTIFICATIONS_SNAPSHOT_KEY);
  const builtRows = useMemo(() => (built ? rowsToShow(built.items) : null), [built]);
  const startsWithList = Boolean(builtRows && builtRows.length > 0);
  const [certifications, setCertifications] = useState(startsWithList ? builtRows : []);
  const [loading, setLoading] = useState(!startsWithList);
  // True until the list has been read in the browser (or that read has
  // failed). On a page built with its list, `loading` is false from the
  // start, but that list is cut down: it has no evidence and no
  // prerequisites, and no certification added since the build. The
  // certification window waits on this, so it never shows a half-filled
  // window or "not found" for something the full list is about to bring.
  const [reading, setReading] = useState(true);
  const [error, setError] = useState(null);
  const [expandedSections, setExpandedSections] = useState(
    startsWithList ? allClosed(builtRows) : {}
  );
  const [sectionRef, inView] = useNearScreen();
  // Set once, by whichever asks first, and never unset: closing the window
  // that asked must not read the list a second time.
  const [wanted, setWanted] = useState(false);
  if (!wanted && (inView || eager)) setWanted(true);

  useEffect(() => {
    // `gone` is set when the page is left, so a late answer changes nothing.
    let gone = false;
    const showRows = (certItems) => {
      setCertifications(certItems);
      // A group the visitor has opened stays open when the list is replaced.
      setExpandedSections((open) => ({ ...allClosed(certItems), ...open }));
    };
    const showFailure = (e) => {
      console.error('Error loading certifications:', e);
      setError('Failed to load certifications');
      setCertifications([]);
    };
    const fetchData = async () => {
      // A page that already shows its built list keeps showing it while the
      // newer one is read, and keeps it if that read fails.
      if (!startsWithList) setLoading(true);
      try {
        const certItems = await loadCertifications(built);
        if (!gone) showRows(certItems);
      } catch (e) {
        if (!gone && !startsWithList) showFailure(e);
      } finally {
        if (!gone) {
          setLoading(false);
          setReading(false);
        }
      }
    };

    if (wanted) fetchData();
    return () => {
      gone = true;
    };
  }, [wanted, built, startsWithList]);

  const certificationsByIssuer = useMemo(() => groupByIssuer(certifications), [certifications]);
  const issuerOrder = useMemo(
    // One named language, so the build and the visitor's browser put the
    // issuers in the same order and the built page is picked up as it is.
    () => Object.keys(certificationsByIssuer).sort((a, b) => a.localeCompare(b, 'en')),
    [certificationsByIssuer]
  );

  const toggleSection = (issuer) => {
    setExpandedSections((prev) => ({
      ...prev,
      [issuer]: !prev[issuer],
    }));
  };

  return {
    sectionRef,
    loading,
    reading,
    error,
    certifications,
    certificationsByIssuer,
    issuerOrder,
    expandedSections,
    toggleSection,
  };
}
