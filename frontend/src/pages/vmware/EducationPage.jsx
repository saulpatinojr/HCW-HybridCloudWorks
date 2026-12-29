import React from 'react';
import { Helmet } from 'react-helmet-async';
import EducationTracks from '@/components/shared/EducationTracks';
import {
  DATA_AS_OF,
  DATA_SOURCE,
  certifications,
  filterLevels,
  learningPaths,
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
      <div className="page-shell flex-grow">
        <header className="mb-10 md:mb-12">
          <h1 className="type-page-title text-ink mb-3">VMware Education & Certifications</h1>
          <p className="type-lead text-ink-2">
            Certification tracks and learning paths for VMware Cloud Foundation, vSphere Foundation,
            vSAN and NSX — from the VCTA through the VCP tracks to the role-based VCAP-VCF exams.
          </p>
        </header>
        <EducationTracks
          provider="vmware"
          certifications={certifications}
          learningPaths={learningPaths}
          resources={resources}
          filterLevels={filterLevels}
          dataAsOf={DATA_AS_OF}
          dataSource={DATA_SOURCE}
        />
      </div>
    </>
  );
}
