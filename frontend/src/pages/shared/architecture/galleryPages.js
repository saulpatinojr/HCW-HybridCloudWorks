/**
 * What each provider's design list says about itself, and the categories a
 * published design is filed under. A design with another category takes the
 * first, and `icon` is drawn for one that names none.
 */
export const GALLERY_PAGES = {
  gcp: {
    title: 'Google Cloud reference architectures',
    lead: 'Designs for Google Cloud you can read and build from, each with its diagram and the way it works, step by step.',
    meta: {
      title: 'GCP Reference Architectures | Hybrid Cloud Works',
      description:
        'Reference architectures for Google Cloud, each with a diagram, a step-by-step walk-through and Terraform to start from',
    },
    categories: ['Compute', 'Data', 'Networking', 'AI/ML', 'Security', 'Serverless'],
    icon: 'hub',
  },
  finops: {
    title: 'FinOps reference architectures',
    lead: 'Designs for seeing, sharing and lowering what the cloud costs, on one provider or several, each with its diagram.',
    meta: {
      title: 'FinOps Reference Architectures | Hybrid Cloud Works',
      description:
        'FinOps architectures for one cloud or several, each with a diagram and a step-by-step walk-through',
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
