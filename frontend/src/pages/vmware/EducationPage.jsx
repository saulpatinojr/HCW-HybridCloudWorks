import React from 'react';
import { Helmet } from 'react-helmet-async';
import EducationTracks from '@/components/shared/EducationTracks';
import {
  DATA_AS_OF,
  DATA_SOURCE,
  certifications,
  filterLevels,
  learningPaths,
  levelMeta,
  resources,
} from '@/data/vmware/education';

export default function VMwareEducationPage() {
  return (
    <>
      <Helmet>
        <title>VMware Education & Certifications | Hybrid Cloud Works</title>
        <meta
          name="description"
          content="VMware certification tracks, learning paths, and resources — VCP and VCAP paths for VMware Cloud Foundation and vSphere."
        />
      </Helmet>
      <div className="page-shell relative z-10 page-sections">
        <header>
          <h1 className="type-page-title text-slate-900 dark:text-white mb-3">
            VMware Education & Certifications
          </h1>
          <p className="type-lead text-slate-600 dark:text-slate-400">
            Certification tracks and learning paths for VMware Cloud Foundation, vSphere Foundation,
            vSAN and NSX — from the VCTA through the VCP tracks to the role-based VCAP-VCF exams.
          </p>
        </header>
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
