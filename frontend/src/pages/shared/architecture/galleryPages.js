/**
 * What each provider's design list says about itself, and the categories a
 * published design is filed under. A design with another category takes the
 * first, and `icon` is drawn for one that names none.
 */
export const GALLERY_PAGES = {
  gcp: {
    title: 'Google Cloud reference architectures',
    lead: 'Designs for Google Cloud, each with its parts, its recovery targets and what it costs to run.',
    meta: {
      title: 'GCP Reference Architectures | Hybrid Cloud Works',
      description: 'Explore production-ready reference architectures for Google Cloud Platform',
    },
    categories: ['Compute', 'Data', 'Networking', 'AI/ML', 'Security', 'Serverless'],
    icon: 'hub',
  },
  finops: {
    title: 'FinOps reference architectures',
    lead: 'Designs for seeing, sharing and lowering what the cloud costs, on one provider or several.',
    meta: {
      title: 'FinOps Reference Architectures | Hybrid Cloud Works',
      description: 'Explore production-ready FinOps and cost optimization architectures',
    },
    categories: [
      'Cost Analysis',
      'Reporting',
      'Billing',
      'Automation',
      'Governance',
      'Optimization',
    ],
    icon: 'trending_down',
  },
};
