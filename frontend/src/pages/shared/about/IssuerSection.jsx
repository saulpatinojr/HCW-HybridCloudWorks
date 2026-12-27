/**
 * One issuer's group on the registry: the toggle row and, when expanded, the
 * grid of cards (#842). Moved out of AboutPage.jsx on 2026-10-04 unchanged.
 */
import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import CertificationCard from './CertificationCard';

export default function IssuerSection({ issuer, certs, isExpanded, onToggle, onOpen }) {
  return (
    <div className="rounded-xl bg-low p-4 md:p-6">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={isExpanded}
          className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-2 text-left transition-colors hover:bg-mid"
          onClick={() => onToggle(issuer)}
        >
          <span className="type-card-title grow text-ink">{issuer}</span>
          <span className="rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
            {certs.length}
          </span>
          <span aria-hidden="true" className="material-symbols-outlined icon-24 text-ink-2">
            {isExpanded ? 'expand_less' : 'expand_more'}
          </span>
        </button>
      </h3>

      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {certs.map((cert) => (
                <CertificationCard key={cert.id} cert={cert} onOpen={onOpen} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
