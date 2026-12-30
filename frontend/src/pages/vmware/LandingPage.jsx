import React from 'react';
import { routes } from '@/lib/routeFactory';
import VmwareArt from '@/components/landing/art/VmwareArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import { certTracksSection } from '@/pages/shared/landing/LandingSections';
import { useHubStats } from '@/pages/shared/landing/hubFigures';
import * as catalogue from '@/data/vmware/education';
import { staticBlueprints } from './architecture-blueprints';

/*
 * What the platform is made of. These two cards describe products, not designs
 * of this site, so they are plain cards and open nothing: VMware has no design
 * page yet (its `architecture-blueprints.js` is empty).
 */
const PLATFORM_CARDS = [
  {
    title: 'VMware Cloud Foundation',
    text: 'Full-stack SDDC blueprint — vSphere, vSAN, NSX, and Aria automation for a consistent private-cloud platform.',
    parts: ['vSphere', 'vSAN', 'NSX', 'Aria'],
  },
  {
    title: 'Hybrid Cloud Extension',
    text: 'HCX-based workload mobility between on-premises vSphere and hyperscaler-hosted VMware SDDCs with zero-downtime migration.',
    parts: ['Azure VMware Solution', 'VMware Cloud on AWS'],
  },
];

const DESIGNS_PATH = routes.architectureDesigns('vmware');

function Blueprint({ title, text, parts }) {
  return (
    <div className="hub-card">
      <h3 className="type-section-title">{title}</h3>
      <p>{text}</p>
      <ul>
        {parts.map((part) => (
          <li key={part}>{part}</li>
        ))}
      </ul>
    </div>
  );
}

/** The data center and the cloud, with HCX as the bridge a machine crosses. */
function Bridge() {
  const [dataCenter, cloud] = PLATFORM_CARDS;
  return (
    <div className="vmware-bridge">
      <Blueprint {...dataCenter} />
      <p className="vmware-link">
        <b>HCX</b> moves workloads with no downtime
      </p>
      <Blueprint {...cloud} />
    </div>
  );
}

/** The stops of the certification path, by their ids in the VMware catalogue. */
export const CERT_PATH = ['vcp-vcf', 'vcap-vcf-admin', 'vcap-vcf-arch', 'vcap-vcf-support'];

export default function VMwareLandingPage() {
  const stats = useHubStats({ provider: 'vmware', blueprints: staticBlueprints, catalogue });
  // "All designs" is offered only when there is a design to open.
  const allDesigns =
    staticBlueprints.length > 0 ? { label: 'All designs', to: DESIGNS_PATH } : null;
  return (
    <ProviderLandingTemplate
      provider="vmware"
      hero={{
        title: 'Architecture intelligence for VMware',
        description:
          'Private-cloud and hybrid architectures built on VMware Cloud Foundation — vSphere, vSAN, and NSX patterns for modernizing the data center and extending it to the hyperscalers.',
        art: <VmwareArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('vmware') },
        stats,
      }}
      sections={[
        {
          title: 'VMware Cloud Foundation and HCX',
          action: allDesigns,
          content: <Bridge />,
        },
        certTracksSection('vmware', { catalogue, ids: CERT_PATH }),
      ]}
    />
  );
}
