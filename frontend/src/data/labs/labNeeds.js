/**
 * What each available lab needs from its workspace, written down so a test
 * can check it. A review in December 2026 found labs whose steps named tools
 * or files the lab image did not contain; this list is what stops that.
 *
 * A lab's steps live in `catalogue.js` and its files live somewhere else: in
 * the lab image (`lab-image/`) or in a folder of this repository that the
 * workspace copies in when it starts. Nothing used to compare the two, so a
 * step could name a file or a command the workspace did not have. This file
 * is the list both sides are held to:
 *
 *   - `labNeeds.test.js` (beside this file) reads every step of every
 *     available lab and fails when a step runs a command, or names a file,
 *     that is not listed here.
 *   - `scripts/lab-dry-run.test.mjs` reads this file and fails when something
 *     listed here is not in the lab image's tool list, the image's offline
 *     copy of the Terraform plug-ins (the provider mirror), or the lab's
 *     folder in this repository.
 *
 * PURE DATA, AND NO IMPORTS. The second test loads this file from outside the
 * website's own folder, so it must not import anything.
 *
 * One entry per lab id. A lab whose `status` is `available` must have one; a
 * lab that is `coming` gets one before it goes back to `available`.
 *
 *   tools            every program the steps run in a terminal
 *   providers        the Terraform plug-ins the lab's samples need from the
 *                    provider mirror, each with its version rule; `[]` says
 *                    the lab needs none
 *   files            the files and folders the steps name that the lab's
 *                    folder must hold when the workspace opens; `*` stands
 *                    for one folder name
 *
 * and, only where a lab has them:
 *
 *   env              environment variables the steps read
 *   providersAbsent  plug-ins a step relies on the mirror NOT having
 *   modules          Terraform modules a sample needs from the image's
 *                    offline copies
 *   contains         text a step tells the learner to find or change
 *   made             files the learner brings, or a step creates
 *   imagePaths       folders in the image a step tells the learner to look at
 */

const provider = (source, version) => Object.freeze({ source, version });
const text = (file, has) => Object.freeze({ file, text: has });

export const LAB_NEEDS = Object.freeze({
  'landing-zone-builder-output': Object.freeze({
    tools: Object.freeze(['python3', 'ls', 'terraform', 'az']),
    // The workspace itself installs from the registry. This is what the
    // sample sent to the lab runner needs, where there is no network.
    providers: Object.freeze([provider('hashicorp/azurerm', '~> 4.0')]),
    modules: Object.freeze([provider('Azure/avm-ptn-alz-management/azurerm', '~> 0.9')]),
    files: Object.freeze(['README.md']),
    // The learner's own download and what unpacking it gives.
    made: Object.freeze([
      'landing-zone.zip',
      'terraform.tf',
      'providers.tf',
      'alz.tf',
      'subscriptions.tf',
      'management.tf',
      'connectivity.tf',
      'identity.tf',
      'application.tf',
      'variables.tf',
      'terraform.tfvars.example',
    ]),
    imagePaths: Object.freeze(['/tmp/run/.terraform']),
  }),
  'terraform-validate-walkthrough': Object.freeze({
    tools: Object.freeze(['terraform', 'cat', 'ls']),
    env: Object.freeze(['TF_CLI_CONFIG_FILE']),
    providers: Object.freeze([
      provider('hashicorp/azurerm', '~> 5.0'),
      provider('hashicorp/random', '~> 3.6'),
    ]),
    // One step asks for this plug-in to see the mirror refuse it.
    providersAbsent: Object.freeze(['hashicorp/aws']),
    files: Object.freeze(['main.tf']),
    contains: Object.freeze([
      text('main.tf', 'resource "random_pet" "smoke"'),
      text('main.tf', '  length = 2'),
    ]),
    made: Object.freeze(['.terraform.lock.hcl']),
    imagePaths: Object.freeze(['/opt/terraform/mirror/registry.terraform.io/hashicorp']),
  }),
  'ansible-syntax-check-walkthrough': Object.freeze({
    tools: Object.freeze(['ansible-playbook', 'ansible-galaxy']),
    providers: Object.freeze([]),
    files: Object.freeze([
      'ansible.cfg',
      'site.yml',
      'requirements.yml',
      'inventory/localhost.yml',
      'roles/',
      'roles/*/meta/argument_specs.yml',
      'roles/*/tasks/main.yml',
    ]),
    contains: Object.freeze([
      text('ansible.cfg', 'inventory = inventory/localhost.yml'),
      text('ansible.cfg', 'roles_path = roles'),
      text('site.yml', '  pre_tasks:'),
      text('requirements.yml', 'collections:'),
    ]),
  }),
  // Not open yet. The entry is written with the lab, so both tests hold its
  // steps and its folder from the first day.
  'kubernetes-manifest-check-walkthrough': Object.freeze({
    tools: Object.freeze(['ls', 'cat', 'hcw-kubeconform', 'helm']),
    providers: Object.freeze([]),
    files: Object.freeze([
      'manifests/',
      'manifests/web.yaml',
      'chart/',
      'chart/Chart.yaml',
      'chart/values.yaml',
      'chart/templates/',
    ]),
    contains: Object.freeze([
      text('manifests/web.yaml', 'targetPort: 8080'),
      text('manifests/web.yaml', 'max-items: "20"'),
      text('chart/values.yaml', 'servicePort: 80'),
    ]),
    made: Object.freeze(['rendered.yaml']),
  }),
});

export default LAB_NEEDS;
