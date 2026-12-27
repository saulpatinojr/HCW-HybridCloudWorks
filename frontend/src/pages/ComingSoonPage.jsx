import React from 'react';
import { Helmet } from 'react-helmet-async';
import NoIndex from '@/components/shared/NoIndex';

export default function ComingSoonPage({ title = 'Coming Soon' }) {
  return (
    <>
      <Helmet>
        <title>{`${title} - Hybrid Cloud Works`}</title>
      </Helmet>
      {/* A placeholder has nothing to find, so search engines are asked to
          leave it out. */}
      <NoIndex />
      <div className="page-shell relative z-10 flex flex-col items-center justify-center min-h-[60vh] gap-6 text-center">
        <span className="material-symbols-outlined icon-96 text-primary">construction</span>
        <h1 className="type-page-title text-foreground">Coming Soon</h1>
        <p className="text-slate-500 dark:text-slate-400 text-lg max-w-md">
          This section is under construction. Check back soon for updates.
        </p>
      </div>
    </>
  );
}
