/**
 * cert-retirements/pages.js: which of each provider's own pages say that a
 * certification is retiring.
 *
 * Microsoft keeps one page with every retirement it has announced, so that
 * page is the source for Azure. No other provider keeps such a list, so each
 * certification's own page is read instead. Nothing here is a blog, a forum
 * or a training company: a date only reaches the site from the provider.
 *
 * `code` and `name` are the site's own (the Learn page catalogues in
 * frontend/src/data). certRetirements.pages.test.js there fails when a
 * certification on a Learn page has no page in this list.
 *
 * `says` is the name as the provider's page writes it, where that differs.
 * A page that does not say the name is not the page we meant to read (a sign
 * in page, an error page), and counts as unread instead of as "nothing is
 * retiring".
 *
 * `data` is where a page's text is read when the page itself arrives empty
 * (json-text.js). `url` stays the address a person opens.
 */
const page = (code, name, url, says = name) => Object.freeze({ code, name, url, says });

const AWS = 'https://aws.amazon.com/certification/';
const GOOGLE = 'https://cloud.google.com/learn/certification/';
const GITHUB = 'https://learn.microsoft.com/en-us/credentials/certifications/';
const HASHICORP = 'https://developer.hashicorp.com/certifications/';
const RED_HAT = 'https://www.redhat.com/en/services/training/';
const FINOPS = 'https://learn.finops.org/';

const BROADCOM = 'https://www.broadcom.com/';
/** A Broadcom page fills itself in from its site's own data, so the data is what is read. */
const broadcomPage = (code, name, slug) => {
  const path = `support/education/vmware/certification/${slug}`;
  return Object.freeze({
    ...page(code, name, `${BROADCOM}${path}`),
    data: `${BROADCOM}api/getjson?url=${path}&locale=en-us`,
  });
};

/** Microsoft's list of announced retirements, for the next twelve months. */
export const MICROSOFT_LIST_URL =
  'https://learn.microsoft.com/en-us/credentials/support/credential-retirement';

export const CERT_PAGES = Object.freeze({
  // One page for all of them; see MICROSOFT_LIST_URL.
  azure: Object.freeze([]),
  aws: Object.freeze([
    page('CLF-C02', 'AWS Certified Cloud Practitioner', `${AWS}certified-cloud-practitioner/`),
    page('AIF-C01', 'AWS Certified AI Practitioner', `${AWS}certified-ai-practitioner/`),
    page('AIB-C01', 'AWS Certified AI Business Strategist', `${AWS}certified-ai-business-strategist/`),
    page('SAA-C03', 'AWS Certified Solutions Architect – Associate', `${AWS}certified-solutions-architect-associate/`),
    page('SOA-C03', 'AWS Certified CloudOps Engineer – Associate', `${AWS}certified-cloudops-engineer-associate/`),
    page('DVA-C03', 'AWS Certified Developer – Associate', `${AWS}certified-developer-associate/`),
    page('DEA-C01', 'AWS Certified Data Engineer – Associate', `${AWS}certified-data-engineer-associate/`),
    page('MLA-C02', 'AWS Certified Machine Learning Engineer – Associate', `${AWS}certified-machine-learning-engineer-associate/`),
    page('AIP-C01', 'AWS Certified Generative AI Developer – Professional', `${AWS}certified-generative-ai-developer-professional/`),
    page('SAP-C03', 'AWS Certified Solutions Architect – Professional', `${AWS}certified-solutions-architect-professional/`),
    page('DOP-C02', 'AWS Certified DevOps Engineer – Professional', `${AWS}certified-devops-engineer-professional/`),
    page('SCS-C03', 'AWS Certified Security – Specialty', `${AWS}certified-security-specialty/`),
    page('ANS-C01', 'AWS Certified Advanced Networking – Specialty', `${AWS}certified-advanced-networking-specialty/`),
  ]),
  gcp: Object.freeze([
    page('CDL', 'Cloud Digital Leader', `${GOOGLE}cloud-digital-leader`),
    page('GAIL', 'Generative AI Leader', `${GOOGLE}generative-ai-leader`),
    page('ACE', 'Associate Cloud Engineer', `${GOOGLE}cloud-engineer`),
    page('ADP', 'Associate Data Practitioner', `${GOOGLE}data-practitioner`),
    page('AGWA', 'Associate Google Workspace Administrator', `${GOOGLE}associate-google-workspace-administrator`),
    page('PCA', 'Professional Cloud Architect', `${GOOGLE}cloud-architect`),
    page('PCD', 'Professional Cloud Developer', `${GOOGLE}cloud-developer`),
    page('PDE', 'Professional Data Engineer', `${GOOGLE}data-engineer`),
    page('PCDBE', 'Professional Cloud Database Engineer', `${GOOGLE}cloud-database-engineer`),
    page('PCDOE', 'Professional Cloud DevOps Engineer', `${GOOGLE}cloud-devops-engineer`),
    page('PCSE', 'Professional Cloud Security Engineer', `${GOOGLE}cloud-security-engineer`),
    page('PCNE', 'Professional Cloud Network Engineer', `${GOOGLE}cloud-network-engineer`),
    page('PMLE', 'Professional Machine Learning Engineer', `${GOOGLE}machine-learning-engineer`),
    page('PSOE', 'Professional Security Operations Engineer', `${GOOGLE}security-operations-engineer`),
    page('PAA', 'Professional Agentic Architect', `${GOOGLE}agentic-architect`),
  ]),
  // GitHub's exams live on Microsoft Learn, whose certification pages carry
  // the date in a note at the top.
  github: Object.freeze([
    page('GH-900', 'GitHub Foundations', `${GITHUB}github-foundations/`),
    page('GH-200', 'GitHub Actions', `${GITHUB}github-actions/`),
    page('GH-300', 'GitHub Copilot', `${GITHUB}github-copilot/`),
    page('GH-500', 'GitHub Advanced Security', `${GITHUB}github-advanced-security/`),
    page('GH-100', 'GitHub Administration', `${GITHUB}github-administration/`),
    page('GH-600', 'GitHub Agentic AI Developer', `${GITHUB}agentic-ai-developer/`, 'Agentic AI Developer'),
  ]),
  // Each exam's own page. The catalogue links the two group pages, which say
  // nothing about one exam.
  terraform: Object.freeze([
    page('TA-004', 'HashiCorp Certified: Terraform Associate', `${HASHICORP}terraform-associate`, 'Terraform Associate'),
    page('TA-ADV', 'HashiCorp Certified: Terraform Authoring and Operations Advanced', `${HASHICORP}terraform-advanced`, 'Terraform Authoring & Operations Advanced'),
    page('TV-003', 'HashiCorp Certified: Vault Associate', `${HASHICORP}vault-associate`, 'Vault Associate'),
    page('TV-ADV', 'HashiCorp Certified: Vault Operations Advanced', `${HASHICORP}vault-advanced`, 'Vault Operations'),
  ]),
  vmware: Object.freeze([
    broadcomPage('VCP-VVF', 'VMware Certified Professional – VMware vSphere Foundation Administrator', 'vcp-vvf-administrator'),
    broadcomPage('VCP-VCF', 'VMware Certified Professional – VMware Cloud Foundation Administrator', 'vcp-vcf-administrator'),
    broadcomPage('VCP-VCF-ARCH', 'VMware Certified Professional – VMware Cloud Foundation Architect', 'vcp-vcf-architect'),
    broadcomPage('VCAP-VCF-ADMIN', 'VMware Certified Advanced Professional – VMware Cloud Foundation Administrator', 'vcap-vcf-administrator9'),
    broadcomPage('VCAP-VCF-ARCH', 'VMware Certified Advanced Professional – VMware Cloud Foundation Architect', 'vcap-vcf-architect9'),
    broadcomPage('VCAP-VCF-SUPPORT', 'VMware Certified Advanced Professional – VMware Cloud Foundation Support', 'vcap-vcf-support9'),
  ]),
  ansible: Object.freeze([
    page('RHCSA (EX200)', 'Red Hat Certified System Administrator', `${RED_HAT}ex200-red-hat-certified-system-administrator-rhcsa-exam`, 'EX200'),
    page('RHCE (EX294)', 'Red Hat Certified Engineer in Ansible', `${RED_HAT}ex294-red-hat-certified-engineer-rhce-exam-red-hat-enterprise-linux`, 'EX294'),
    page('EX374', 'Red Hat Certified Specialist in Developing Automation with AAP', `${RED_HAT}red-hat-certified-specialist-developing-automation-ansible-automation-platform-exam`, 'EX374'),
    page('EX467', 'Red Hat Certified Specialist in Managing Automation with AAP', `${RED_HAT}ex467-red-hat-certified-specialist-managing-automation-ansible-automation-platform-exam`, 'EX467'),
  ]),
  finops: Object.freeze([
    page('FOCP', 'FinOps Certified Practitioner', `${FINOPS}path/finops-certified-practitioner-self-paced`),
    page('FOCB', 'FinOps Certified Professional', `${FINOPS}path/finops-certified-professional`),
    page('FOCE', 'FinOps Certified Engineer', `${FINOPS}page/finops-certified-engineer`),
    page('FOFA', 'FinOps Certified FOCUS Analyst', `${FINOPS}finops-certified-focus-analyst-certification`),
    page('FOAV', 'FinOps Certified: AI Value', `${FINOPS}path/certified-finops-for-ai`),
    page('FOTV', 'FinOps Certified: Technology Value', `${FINOPS}path/technology-value`),
  ]),
  // The other Docker row is a LinkedIn Learning certificate, a course with no
  // exam to retire, so only Mirantis' exam has a page here.
  docker: Object.freeze([
    page('DCA', 'Docker Certified Associate', 'https://training.mirantis.com/certification/dca-certification-exam/'),
  ]),
});

/** Every provider that is read, in no particular order: the watch picks the one read longest ago. */
export const PROVIDERS = Object.freeze(Object.keys(CERT_PAGES));
