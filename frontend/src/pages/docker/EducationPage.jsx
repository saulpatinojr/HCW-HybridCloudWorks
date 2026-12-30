import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import EducationTracks from '@/components/shared/EducationTracks';
import {
  CREDENTIALS_NOTE,
  DATA_AS_OF,
  DATA_SOURCE,
  certifications,
  filterLevels,
  learningPaths,
  resources,
} from '@/data/docker/education';
import { staticRoutes } from '@/lib/routeFactory';

/**
 * `/docker/education` (#778): Docker's own learning paths and the two
 * credentials that carry Docker's name, from the checked, dated catalogue in
 * src/data/docker/education.js, on the same EducationTracks body as Ansible's
 * and VMware's pages. Docker runs no exam of its own, and the page says so
 * before any card, in the catalogue's own words (`CREDENTIALS_NOTE`), so the
 * two certification cards cannot be read as Docker's.
 */
export default function DockerEducationPage() {
  return (
    <>
      <Helmet>
        <title>Docker Learning | Hybrid Cloud Works</title>
        <meta
          name="description"
          content="Docker's own learning paths, from a first container to multi-stage builds, Compose and supply-chain security, and the two credentials that carry Docker's name, with who issues each."
        />
      </Helmet>
      <div className="page-shell flex-grow">
        <header className="mb-10 md:mb-12">
          <h1 className="type-page-title text-ink mb-3">Docker Learning</h1>
          <p className="type-lead text-ink-2">
            Docker teaches through short, self-guided modules in its documentation: a first
            container, building images, Compose, supply-chain security and more. Every browser lab
            on this site runs in a Docker container too, so you can{' '}
            <Link to={staticRoutes.labs} className="underline underline-offset-4">
              try things out in one
            </Link>{' '}
            while you read.
          </p>
          <p
            data-testid="docker-credentials-note"
            className="mt-4 page-text rounded-lg bg-soft px-4 py-3 text-on-soft"
          >
            {CREDENTIALS_NOTE}
          </p>
        </header>
        <EducationTracks
          provider="docker"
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
