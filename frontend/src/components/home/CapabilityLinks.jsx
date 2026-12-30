/**
 * What the site is for, in three columns, each ending in its ways in. The
 * links used to sit in a pane that only a mouse could open; they are simply
 * on the page now, so a finger and a keyboard reach them too.
 *
 * A link to a section with nothing published is left out
 * (data/sectionContent.js), and a column with no link left is left out whole.
 */
import React from 'react';
import { Link } from 'react-router';
import { routes } from '@/lib/routeFactory';
import { withContent } from '@/data/sectionContent';

const ALL_CAPABILITIES = [
  {
    title: 'Build and Test',
    text: 'Read architecture designs that come with a diagram, the Terraform to build them and a scored assessment.',
    links: [
      { label: 'Azure Architectures', to: routes.architectureDesigns('azure') },
      { label: 'AWS Architectures', to: routes.architectureDesigns('aws') },
      { label: 'Google Cloud (GCP) Architectures', to: routes.architectureDesigns('gcp') },
      { label: 'FinOps Architectures', to: routes.architectureDesigns('finops') },
    ],
  },
  {
    title: 'Learnings and Certifications',
    text: 'Study guides and certification paths to master cloud technologies.',
    links: [
      { label: 'Azure Learning', to: routes.education('azure') },
      { label: 'AWS Learning', to: routes.education('aws') },
      { label: 'Google Cloud (GCP) Learning', to: routes.education('gcp') },
      { label: 'Terraform Learning', to: routes.education('terraform') },
      { label: 'GitHub Learning', to: routes.education('github') },
      { label: 'VMware Learning', to: routes.education('vmware') },
      { label: 'FinOps (FOCUS 1.4) Learning', to: routes.education('finops') },
    ],
  },
  {
    title: 'Frameworks and Practices',
    text: 'Accelerate development with standardized frameworks and automated DevOps workflows tailored for scale.',
    // What the column is called while no Frameworks page has anything
    // published, so its name says what it holds.
    withoutFrameworks: {
      title: 'Modules and Workflows',
      text: 'Pages on Terraform modules and GitHub workflows.',
    },
    links: [
      { label: 'Azure Frameworks', to: routes.frameworks('azure'), framework: true },
      { label: 'AWS Frameworks', to: routes.frameworks('aws'), framework: true },
      { label: 'Google Cloud (GCP) Frameworks', to: routes.frameworks('gcp'), framework: true },
      { label: 'FinOps Frameworks', to: routes.frameworks('finops'), framework: true },
      { label: 'Terraform Modules', to: routes.modules('terraform') },
      { label: 'GitHub Workflows', to: routes.workflows('github') },
    ],
  },
];

/** The columns as the page shows them: each with the links that lead somewhere. */
export const CAPABILITIES = ALL_CAPABILITIES.map(({ withoutFrameworks, ...capability }) => {
  const links = withContent(capability.links, 'to');
  const renamed = withoutFrameworks && !links.some((link) => link.framework);
  return { ...capability, ...(renamed ? withoutFrameworks : {}), links };
}).filter((capability) => capability.links.length > 0);

export default function CapabilityLinks() {
  return (
    <div className="grid gap-10 md:grid-cols-3 md:gap-8">
      {CAPABILITIES.map((capability) => (
        <div key={capability.title}>
          <h3 className="type-card-title">{capability.title}</h3>
          <p className="mt-2 text-ink-2">{capability.text}</p>
          <ul className="mt-4">
            {capability.links.map((link) => (
              <li key={link.label}>
                <Link
                  to={link.to}
                  className="flex min-h-11 items-center font-semibold text-link underline decoration-1 underline-offset-4"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
