import React from 'react';
import { Helmet } from 'react-helmet-async';
import EducationTracks from '@/components/shared/EducationTracks';
import ProviderLabsSection from '@/components/labs/ProviderLabsSection';
import {
  DATA_AS_OF,
  DATA_SOURCE,
  certifications,
  filterLevels,
  learningPaths,
  levelMeta,
  resources,
} from '@/data/ansible/education';

export default function AnsibleEducationPage() {
  return (
    <>
      <Helmet>
        <title>Ansible Education & Certifications | Hybrid Cloud Works</title>
        <meta
          name="description"
          content="Ansible certification tracks, learning paths, and automation resources — covering RHCSA, RHCE, and Specialist certifications."
        />
      </Helmet>
      <div className="page-shell relative z-10 page-sections">
        <header>
          <h1 className="type-page-title text-slate-900 dark:text-white mb-3">
            Ansible Education & Certifications
          </h1>
          <p className="type-lead text-slate-600 dark:text-slate-400">
            Validate your infrastructure automation and configuration management skills with Red Hat
            Ansible certification tracks. New to Red Hat? Start with RHCSA to build core Linux
            foundations before automating them with RHCE.
          </p>
        </header>
        {/* The site's own Ansible lab, under this hub (ADR 0033 §8). */}
        <ProviderLabsSection provider="ansible" />
        <EducationTracks
          certifications={certifications}
          learningPaths={learningPaths}
          resources={resources}
          levelMeta={levelMeta}
          filterLevels={filterLevels}
          dataAsOf={DATA_AS_OF}
          dataSource={DATA_SOURCE}
        />
      </div>
    </>
  );
}
