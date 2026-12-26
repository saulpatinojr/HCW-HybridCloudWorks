/**
 * The certification registry's data (#842): loaded as soon as the
 * Certifications page opens (`eager`), normalised, grouped by issuer in each issuer's order,
 * with the expanded flag of each group. Moved out of AboutPage.jsx on
 * 2026-10-04 unchanged; the rules it applies are in certificationSorting.js.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchPublicSnapshot } from '@/lib/publicApi';
import { loadStaticSnapshot } from '@/lib/publicData';
import { newerSnapshot } from '@/lib/speakingEvents';
import { normalizeCertification } from './certifications';
import { classifyMicrosoft, featuredFirst, groupByIssuer } from './certificationSorting';

/** The rows the page shows, featured first. */
async function loadCertifications() {
  // The newer of the deploy-time JSON and the live published snapshot,
  // so Publish snapshot has an effect before the next deploy (ADR 0033
  // §1). Either read failing leaves the other.
  const [staticDoc, liveDoc] = await Promise.all([
    loadStaticSnapshot('certifications'),
    fetchPublicSnapshot('certifications').catch(() => null),
  ]);
  let rawItems = newerSnapshot(staticDoc, liveDoc)?.items || [];

  try {
    rawItems = rawItems.filter((item) => item && typeof item === 'object');
  } catch {
    rawItems = [];
  }

  const certItems = rawItems
    .map((d) => normalizeCertification(d))
    .filter((cert) => cert.display === true)
    .map(classifyMicrosoft);
  certItems.sort(featuredFirst);
  return certItems;
}

/**
 * `sectionRef` goes on the registry section. With `eager` true, as the
 * Certifications page passes it, the list is read at once; without it,
 * nothing is fetched until the section is within 200px of the viewport.
 */
export function useCertifications({ eager = false } = {}) {
  const [certifications, setCertifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [expandedSections, setExpandedSections] = useState({});
  const [inView, setInView] = useState(false);
  // Set once, by whichever asks first, and never unset: closing the window
  // that asked must not read the list a second time.
  const [wanted, setWanted] = useState(false);
  if (!wanted && (inView || eager)) setWanted(true);
  const sectionRef = useRef(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!wanted) return;
    const fetchData = async () => {
      setLoading(true);
      try {
        const certItems = await loadCertifications();
        setCertifications(certItems);
        setExpandedSections(Object.fromEntries(certItems.map((cert) => [cert.issuer, false])));
      } catch (e) {
        console.error('Error loading certifications:', e);
        setError('Failed to load certifications');
        setCertifications([]);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [wanted]);

  const certificationsByIssuer = useMemo(() => groupByIssuer(certifications), [certifications]);
  const issuerOrder = useMemo(
    () => Object.keys(certificationsByIssuer).sort((a, b) => a.localeCompare(b)),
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
    error,
    certifications,
    certificationsByIssuer,
    issuerOrder,
    expandedSections,
    toggleSection,
  };
}
