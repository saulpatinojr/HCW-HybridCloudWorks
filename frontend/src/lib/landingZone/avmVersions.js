/**
 * The Azure Verified Modules the Landing Zone Builder emits (#667), pinned.
 *
 * EXACTLY THESE FOUR, and the versions are looked up, not remembered. Each
 * `version` is the latest the Terraform Registry listed on `verifiedOn`, read
 * from `https://registry.terraform.io/v1/modules/Azure/<name>/azurerm` and
 * cross-checked against the repository's latest GitHub release the same day.
 * Three are the ALZ pattern modules HashiCorp's validated pattern calls; the
 * fourth is the virtual network resource module every spoke is built from.
 * The pattern module for application landing zones,
 * avm-ptn-alz-application-landing-zone-identity-and-access, was on GitHub as
 * the unfilled AVM template with no release and no registry listing on the
 * verification date, so the builder does not call it; a spoke is a resource
 * module call plus a `subscription_placement` entry in avm-ptn-alz instead.
 * `avm-ptn-hubnetworking` is archived and is not here on purpose;
 * hcl.test.js asserts it never reaches the output.
 *
 * `requiredProviders` is each module's `required_providers` at its pinned
 * tag, read from that tag's `terraform.tf`. It drives two things that must
 * agree: the root `terraform.tf` declares every provider any module needs,
 * and every emitted `module` block's `providers` map names every provider
 * that module requires, because once a block carries a `providers` argument
 * Terraform stops inheriting defaults for the providers it leaves out.
 */
export const AVM_VERIFIED_ON = '2026-12-23';

const registryUrl = (name) => `https://registry.terraform.io/modules/Azure/${name}/azurerm`;
const repositoryUrl = (name) => `https://github.com/Azure/terraform-azurerm-${name}`;

const avm = (name, version, requiredProviders) =>
  Object.freeze({
    name,
    source: `Azure/${name}/azurerm`,
    version,
    verifiedOn: AVM_VERIFIED_ON,
    registry: registryUrl(name),
    repository: repositoryUrl(name),
    requiredProviders: Object.freeze(requiredProviders),
  });

/** Keyed by module name; every `version` is a published release string. */
export const AVM_MODULES = Object.freeze({
  'avm-ptn-alz': avm('avm-ptn-alz', '0.24.0', ['alz', 'azapi', 'time']),
  'avm-ptn-alz-management': avm('avm-ptn-alz-management', '0.10.0', ['azapi', 'azurerm']),
  'avm-ptn-alz-connectivity-hub-and-spoke-vnet': avm(
    'avm-ptn-alz-connectivity-hub-and-spoke-vnet',
    '0.18.6',
    ['azapi', 'azurerm']
  ),
  'avm-res-network-virtualnetwork': avm('avm-res-network-virtualnetwork', '0.23.0', ['azapi']),
});

export const AVM_MODULE_NAMES = Object.freeze(Object.keys(AVM_MODULES));

export const AVM_SOURCES = Object.freeze(Object.values(AVM_MODULES).map((module) => module.source));

const AVM_BY_SOURCE = new Map(Object.values(AVM_MODULES).map((module) => [module.source, module]));

/** The pinned module by name; null for a name this builder does not emit. */
export function avmModule(name) {
  return AVM_MODULES[name] ?? null;
}

/** Whether a `source` string is one of the four pinned modules. */
export function isAvmSource(source) {
  return AVM_BY_SOURCE.has(source);
}

/*
 * What each module above requires of Terraform and its providers, which
 * PROVIDER_PINS below and the shared Terraform rule in terraformVersion.js
 * must both satisfy. The Terraform rule lives there, not here, because the
 * AWS and Google Cloud packs write the same line (#1860).
 * Each module's own `terraform.tf` at its pinned tag, read on 2026-12-23
 * (https://raw.githubusercontent.com/Azure/terraform-azurerm-<module>/v<version>/terraform.tf):
 *
 *   avm-ptn-alz 0.24.0        terraform >= 1.12, < 2.0; alz ~> 0.21,
 *                             azapi ~> 2.12, time ~> 0.9
 *   management 0.10.0         terraform >= 1.9, < 2.0; azapi ~> 2.12,
 *                             azurerm ~> 4.35
 *   connectivity 0.18.6       terraform ~> 1.12; azapi ~> 2.12,
 *                             azurerm ~> 4.0
 *   virtual network 0.23.0    terraform >= 1.9, < 2.0; azapi ~> 2.12
 *
 * avm-ptn-alz 0.23.0 dropped modtm and random from its own file (0.22.0
 * declared both), so its block's `providers` map no longer names them:
 * Terraform refuses a map entry for a provider the module does not declare
 * ("Reference to undefined provider"), and `terraform init` of the build
 * failed on `modtm = modtm` until the row above was corrected (#2005).
 * connectivity 0.18.6 dropped the same two, and `terraform validate` failed
 * with "Provider type mismatch" until its row was corrected (#2301). No
 * module above declares them now. The root still does: these modules carry
 * `removed` blocks for the `modtm` record an older build put in the state.
 *
 * So the floor of 1.12 comes from avm-ptn-alz and connectivity, and each
 * line of PROVIDER_PINS below is the tightest lower bound across the four
 * files above, with two exceptions: modtm, kept for those `removed`
 * blocks alone, and random. The modules these four call in
 * turn (the children the lab image vendors, AVM_CHILD_MODULES in
 * lab-image/versions.env) take their providers from the root by
 * inheritance and declare bounds of their own, read from the same tags on
 * 2026-12-23:
 *
 *   random ~> 3.6         avm-utl-interfaces, which avm-ptn-alz and the
 *                         virtual network module both call. This is why
 *                         random stays pinned at `~> 3.6`, and why the root
 *                         still needs random although no file above asks
 *                         for it.
 *   time ~> 0.13          avm-res-network-privatednszone 0.6.0, new in the
 *                         connectivity tree at 0.18.4, and two more in
 *                         its tree at 0.18.6. The root's
 *                         `~> 0.9` admits it.
 *   azurerm >= 4.62.0     connectivity's own virtual-network-gateway
 *                         submodule since 0.18.4 (it was `~> 4.0` at 0.18.1).
 *                         The root's `~> 4.35` admits it.
 *
 * Terraform takes the newest release every constraint in the tree accepts,
 * so a root pin looser than a child's bound is still valid; the two lines
 * that are looser (time, azurerm) are recorded here so nobody reads the
 * pins as the whole story. `~> 0.21` is Terraform's pessimistic constraint
 * on a two-part version: it means `>= 0.21, < 1.0`, not 0.21.x.
 *
 * KEEP THIS TABLE IN STEP WITH THE PINS. A bump of a module above changes
 * its row; .github/workflows/update-avm-versions.yml flags a release whose
 * `required_providers` differ as a hand edit for its pull request (#1656).
 *
 * The lab image's provider mirror (lab-image/versions.env, the
 * PROVIDER_*_VERSION lines and PROVIDER_AZURERM_V4_VERSION) must satisfy
 * every line here; scripts/lab-image-avm-vendoring.test.mjs checks the
 * modules it vendors. Its azurerm 5.x copy satisfies none of the azurerm
 * constraints above, so Terraform picks the 4.x copy it also carries.
 */

/**
 * What someone must do before applying this build over a landing zone that
 * an earlier build deployed, per module, when a pinned release is a breaking
 * upgrade. The generated README prints each one whose module is pinned at or
 * above `since` (hcl/readme.js). A note stays while the pin is at or above
 * its release: anyone upgrading from below it still needs it. Written by
 * hand from the release notes; the weekly update flags a release, it does
 * not read its notes (#1658).
 */
export const AVM_UPGRADE_NOTES = Object.freeze([
  Object.freeze({
    module: 'avm-ptn-alz-connectivity-hub-and-spoke-vnet',
    since: '0.18.1',
    note:
      'Azure Bastion moves from the azurerm provider to azapi. Before applying this build over a ' +
      'landing zone an earlier build deployed with a version below 0.18.1, migrate the Bastion ' +
      "resources' Terraform state from azurerm to azapi as the module's README section " +
      '"Upgrading Azure Bastion" describes. Without it, Bastion is destroyed and recreated, which ' +
      'interrupts connectivity. Read the plan before applying either way: a known AzAPI issue can ' +
      'still plan a replacement. A new deployment is not affected.',
    url: 'https://github.com/Azure/terraform-azurerm-avm-ptn-alz-connectivity-hub-and-spoke-vnet/releases/tag/v0.18.1',
  }),
  // Read from the READMEs of the child modules 0.18.6 calls: azurefirewall
  // 0.5.0, firewallpolicy 0.4.0, publicipaddress 0.3.0, ddosprotectionplan
  // 0.4.0 and dnsresolver 0.9.0.
  Object.freeze({
    module: 'avm-ptn-alz-connectivity-hub-and-spoke-vnet',
    since: '0.18.6',
    note:
      'Azure Firewall, its policy, public IP addresses, the DDoS plan and the private DNS resolver ' +
      'move from the azurerm provider to azapi. Terraform moves their state records itself, so a ' +
      'plan over a landing zone deployed with a version below 0.18.6 should show in-place updates and ' +
      'a few added helper records, with none of these resources replaced or destroyed; stop if any ' +
      'is. The private IP address of the firewall can show as known after apply; it stays the same. ' +
      'Before applying, remove any ReadOnly lock on them, on their resource group or on the ' +
      'subscription (it blocks the updates), or change it to CanNotDelete, and do not plan with ' +
      '-refresh=false. A new deployment is not affected.',
    url: 'https://github.com/Azure/terraform-azurerm-avm-ptn-alz-connectivity-hub-and-spoke-vnet/releases/tag/v0.18.6',
  }),
]);

/**
 * Top-level inputs a module started to require at a release, so a block
 * that left them out stops validating once the pin reaches that release
 * (#1868). Written by hand from the release's `variables.tf`, like the notes
 * above; the weekly update does not read inputs. Two places read each row
 * while the module's pin is at or above `since`: the builder's emitter
 * passes `builderValue`, and the weekly update adds `smokeValue` to the
 * smoke payload's block for the module when it moves the pin past `since`
 * (lab-image/smoke/terraform-validate-payload/main.tf). Below `since` the
 * input is left out on purpose: the older release has no such variable, and
 * Terraform refuses an argument the module does not declare.
 *
 * connectivity 0.18.2 added `variable "location"` (string, not nullable, no
 * default) in a patch release whose notes do not mention it; 0.18.1 has no
 * such variable.
 */
export const AVM_REQUIRED_INPUTS = Object.freeze([
  Object.freeze({
    module: 'avm-ptn-alz-connectivity-hub-and-spoke-vnet',
    input: 'location',
    since: '0.18.2',
    builderValue: 'var.location',
    smokeValue: '"centralus"',
    url: 'https://github.com/Azure/terraform-azurerm-avm-ptn-alz-connectivity-hub-and-spoke-vnet/blob/v0.18.2/variables.tf',
  }),
]);

/** `1.2.3` compared as numbers: negative, zero or positive. */
function compareRelease(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/**
 * The AVM_REQUIRED_INPUTS rows that apply to one module at a version (by
 * default its pin), in table order. Empty below every row's `since`.
 */
export function requiredInputs(name, version = AVM_MODULES[name]?.version) {
  if (!version) return [];
  return AVM_REQUIRED_INPUTS.filter(
    (row) => row.module === name && compareRelease(version, row.since) >= 0
  );
}

export const PROVIDER_PINS = Object.freeze([
  Object.freeze({ name: 'alz', source: 'azure/alz', version: '~> 0.21' }),
  Object.freeze({ name: 'azapi', source: 'Azure/azapi', version: '~> 2.12' }),
  Object.freeze({ name: 'azurerm', source: 'hashicorp/azurerm', version: '~> 4.35' }),
  Object.freeze({ name: 'modtm', source: 'azure/modtm', version: '~> 0.3' }),
  Object.freeze({ name: 'random', source: 'hashicorp/random', version: '~> 3.6' }),
  Object.freeze({ name: 'time', source: 'hashicorp/time', version: '~> 0.9' }),
]);

export const PROVIDER_NAMES = Object.freeze(PROVIDER_PINS.map((pin) => pin.name));

/**
 * The providers whose configuration is a subscription, so a module block
 * maps them to the alias for the subscription it deploys into. Every other
 * provider (alz, modtm, random, time) has no subscription and maps to its
 * default configuration.
 */
export const SUBSCRIPTION_SCOPED_PROVIDERS = Object.freeze(['azurerm', 'azapi']);

/**
 * The ALZ library release the alz provider reads the `alz` architecture from:
 * the latest `platform/alz` tag on Azure/Azure-Landing-Zones-Library on the
 * verification date.
 */
export const ALZ_LIBRARY_REFERENCE = Object.freeze({ path: 'platform/alz', ref: '2026.08.1' });
