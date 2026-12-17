/**
 * Each provider's name as a visitor reads it, by the key the addresses use
 * (`gcp` is "Google Cloud"). One list, so the menu and the pages spell a
 * provider the same way.
 */
export const PROVIDER_DISPLAY_NAMES = Object.freeze({
  azure: 'Azure',
  aws: 'AWS',
  gcp: 'Google Cloud',
  vmware: 'VMware',
  github: 'GitHub',
  finops: 'FinOps',
  terraform: 'Terraform',
  docker: 'Docker',
  ansible: 'Ansible',
});
