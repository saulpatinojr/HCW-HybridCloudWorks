import React from 'react';
import { Link } from 'react-router';
import { routes } from '@/lib/routeFactory';
import VmwareArt from '@/components/landing/art/VmwareArt';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import { certTracksSection, frameworksSection } from '@/pages/shared/landing/LandingSections';

const ARCHITECTURE_CARDS = [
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
    <Link to={DESIGNS_PATH} className="hub-card">
      <h3 className="type-section-title">{title}</h3>
      <p>{text}</p>
      <ul>
        {parts.map((part) => (
          <li key={part}>{part}</li>
        ))}
      </ul>
    </Link>
  );
}

/** The data center and the cloud, with HCX as the bridge a machine crosses. */
function Bridge() {
  const [dataCenter, cloud] = ARCHITECTURE_CARDS;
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

const FRAMEWORKS = [
  {
    name: 'VMware Cloud Foundation',
    description:
      'Integrated software-defined data center stack with standardized architecture for compute, storage, and networking.',
  },
  {
    name: 'VMware Validated Designs',
    description:
      'Prescriptive, tested blueprints for deploying and operating VMware SDDC environments at scale.',
  },
  {
    name: 'NSX Reference Designs',
    description:
      'Network virtualization and micro-segmentation patterns for zero-trust east-west security.',
  },
];

const CERTS = [
  {
    code: 'VCP-VCF',
    title: 'VCP — VMware Cloud Foundation',
    difficulty: 'Professional',
    duration: '~3 months',
    skills: ['vSphere', 'vSAN', 'NSX'],
  },
  {
    code: 'VCAP-VCF',
    title: 'VCAP — VMware Cloud Foundation',
    difficulty: 'Advanced',
    duration: '~6 months',
    skills: ['Administrator', 'Architect', 'Support'],
  },
];

export default function VMwareLandingPage() {
  return (
    <ProviderLandingTemplate
      provider="vmware"
      hero={{
        title: 'Architecture intelligence for VMware',
        description:
          'Private-cloud and hybrid architectures built on VMware Cloud Foundation — vSphere, vSAN, and NSX patterns for modernizing the data center and extending it to the hyperscalers.',
        art: <VmwareArt />,
        cta: { label: 'Explore Architectures', to: routes.architectureDesigns('vmware') },
        stats: [
          { value: '3', label: 'Validated Designs' },
          { value: '2', suffix: '+', label: 'Reference Blueprints' },
          { value: '2', label: 'Cert Tracks' },
        ],
      }}
      sections={[
        {
          title: 'VMware reference architectures',
          action: { label: 'All designs', to: DESIGNS_PATH },
          content: <Bridge />,
        },
        frameworksSection('vmware', FRAMEWORKS),
        certTracksSection('vmware', {
          certs: CERTS,
          linkFor: () => routes.education('vmware'),
        }),
      ]}
    />
  );
}
