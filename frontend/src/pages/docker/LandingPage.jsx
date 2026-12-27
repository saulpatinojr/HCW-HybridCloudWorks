import React from 'react';
import { Link } from 'react-router';
import { routes, staticRoutes } from '@/lib/routeFactory';
import DockerArt from '@/components/landing/art/DockerArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import { ComingSoon } from './DockerPlaceholderPage';

/*
 * Docker as a service provider (owner request 2026-09-28): the Terraform
 * landing page's template, with three focus areas, each linking to its own
 * page as Terraform's sections link to theirs: building images (#772), the
 * Docker Desktop app (#773) and the sandbox recipe (#774). An area marked
 * `available` says so and shows its link; one without it would say what it
 * will cover and that it is coming, which no area does today. Nothing here
 * reads the content API, and the template's live-content panel is off,
 * because the guides are pages of their own rather than published articles.
 *
 * Facts the first area states, from lab-image/: one Dockerfile with two final
 * targets, every direct download checked against a pinned checksum (versions.env),
 * and the publish workflow attaching a provenance attestation.
 */

export const FOCUS_AREAS = [
  {
    id: 'building-images',
    title: 'Building images',
    text: 'Writing Dockerfiles that stay small and quick to rebuild, multi-stage builds that keep build tools out of the image you ship, and provenance attestations that record how an image was made. The worked example is hcw-lab, the image every browser lab on this site runs: one Dockerfile, two build targets, and every direct download checked against a pinned checksum.',
    tags: ['Dockerfiles', 'Multi-stage builds', 'Provenance'],
    available: true,
    link: { label: 'Read the guide to building images', to: routes.buildingImages('docker') },
  },
  {
    id: 'docker-desktop',
    title: 'The Docker Desktop app',
    text: 'Installing Docker Desktop on Windows and macOS, then using it day to day: running and inspecting containers, managing images and volumes, the WSL 2 backend and resource limits, running the lab image, and how the app relates to Docker Engine on a Linux server.',
    tags: ['Install', 'Containers', 'Images and volumes'],
    available: true,
    link: { label: 'Read the Docker Desktop guide', to: routes.desktop('docker') },
  },
  {
    id: 'agent-sandbox',
    title: 'Running an agent in a sandbox',
    text: 'Docker Sandboxes run a coding agent in an isolated microVM on your own machine, with only the folder you give it. The recipe points one at a landing zone from the Landing Zone Builder, so the agent can validate and explain the Terraform without ever planning or applying it.',
    tags: ['Docker Sandboxes', 'Coding agents', 'Landing zones'],
    available: true,
    link: { label: 'Run an agent in a sandbox', to: routes.sandboxes('docker') },
  },
];

/** What the lab image is made of, last layer first. Each line is from lab-image/Dockerfile. */
const LAB_IMAGE_LAYERS = [
  { code: 'COPY --from=toolbuild', text: 'git and curl, built in a stage of their own' },
  { code: 'COPY --from=fetch', text: 'terraform, helm and kubeconform' },
  { code: 'sha256sum -c', text: 'Each download is checked against its pinned checksum' },
  { code: 'FROM python:slim-trixie', text: 'The base image, pinned by its digest' },
];

function LabImage() {
  return (
    <ol className="docker-layers">
      {LAB_IMAGE_LAYERS.map((layer) => (
        <li key={layer.code}>
          <code className="font-mono text-ink">{layer.code}</code>
          <span className="text-ink-2">{layer.text}</span>
        </li>
      ))}
    </ol>
  );
}

function FocusArea({ area }) {
  return (
    <li className="docker-container" data-testid={area.id}>
      <h3 className="type-section-title">{area.title}</h3>
      <p>{area.text}</p>
      <p className="font-semibold">{area.tags.join(', ')}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
        {area.link && (
          <Link to={area.link.to} className="hub-button">
            {area.link.label}
          </Link>
        )}
        {area.available ? <span className="text-sm">Available now</span> : <ComingSoon />}
      </div>
    </li>
  );
}

export default function DockerLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="docker"
      hero={{
        title: 'Container intelligence with Docker',
        description:
          'Three guides you can follow today: building container images, using the Docker Desktop app day to day, and running a coding agent in a sandbox. The worked example is the image behind this site’s own browser labs.',
        art: <DockerArt />,
        cta: { label: 'Explore the browser labs', to: staticRoutes.labs },
      }}
      sections={[
        {
          title: 'Three guides',
          content: (
            <ol className="docker-load">
              {FOCUS_AREAS.map((area) => (
                <FocusArea key={area.id} area={area} />
              ))}
            </ol>
          ),
        },
        { title: 'What is inside the lab image', content: <LabImage /> },
      ]}
      latestContent={false}
    />
  );
}
