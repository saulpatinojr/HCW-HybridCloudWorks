/** The image-tools set: the tools baked into the lab images and the Terraform providers in their mirror (see lab-pin-bumps.mjs). */
import { README_PATH, VERSIONS_ENV_PATH } from './lab-pin-constants.mjs';
import { sumsLine } from './lab-pin-indexes.mjs';
import { applyBumps, readEnv, replaceOne } from './lab-pin-edits.mjs';
import { envEditOf, lineOf, STABLE_VERSION } from './lab-pin-ansible-core.mjs';
import { compareVersions, coreVersion, newest } from './lab-pins-versions.mjs';
import { newestAptVersion, newestGitHubRelease, newestHashicorp } from './lab-pins-fetch.mjs';
import { newLineReport } from './lab-pin-k8s-schemas.mjs';
import { checkAdvisories } from './lab-pin-advisories.mjs';

export { SCHEMA_TREE_URL } from './lab-pin-k8s-schemas.mjs';

// ── Lab image tools, providers and Azure CLI (image-tools) ────────────────

export const PROVIDER_SPECS = Object.freeze({
  azurerm: {
    namespace: 'hashicorp',
    name: 'azurerm',
    line: '5',
    versionKey: 'PROVIDER_AZURERM_VERSION',
    shaKey: 'PROVIDER_AZURERM_SHA256',
    label: 'azurerm provider (5.x line)',
  },
  azurermV4: {
    namespace: 'hashicorp',
    name: 'azurerm',
    line: '4',
    versionKey: 'PROVIDER_AZURERM_V4_VERSION',
    shaKey: 'PROVIDER_AZURERM_V4_SHA256',
    label: 'azurerm provider (4.x line)',
  },
  azapi: {
    namespace: 'azure',
    name: 'azapi',
    versionKey: 'PROVIDER_AZAPI_VERSION',
    shaKey: 'PROVIDER_AZAPI_SHA256',
    label: 'azapi provider',
  },
  alz: {
    namespace: 'azure',
    name: 'alz',
    versionKey: 'PROVIDER_ALZ_VERSION',
    shaKey: 'PROVIDER_ALZ_SHA256',
    label: 'alz provider',
  },
  random: {
    namespace: 'hashicorp',
    name: 'random',
    versionKey: 'PROVIDER_RANDOM_VERSION',
    shaKey: 'PROVIDER_RANDOM_SHA256',
    label: 'random provider',
  },
  modtm: {
    namespace: 'azure',
    name: 'modtm',
    versionKey: 'PROVIDER_MODTM_VERSION',
    shaKey: 'PROVIDER_MODTM_SHA256',
    label: 'modtm provider',
  },
  time: {
    namespace: 'hashicorp',
    name: 'time',
    versionKey: 'PROVIDER_TIME_VERSION',
    shaKey: 'PROVIDER_TIME_SHA256',
    label: 'time provider',
  },
});

export const README_MIRROR_RE =
  /(The mirror holds azurerm [^\s]+ and [^\s]+, azapi [^\s]+, alz\s+[^\s]+, random [^\s]+, modtm [^\s]+ and time [^\s]+, each zip verified after)/m;

export function renderReadmeMirrorProse(versions) {
  return `The mirror holds azurerm ${versions.PROVIDER_AZURERM_VERSION} and ${versions.PROVIDER_AZURERM_V4_VERSION}, azapi ${versions.PROVIDER_AZAPI_VERSION}, alz\n  ${versions.PROVIDER_ALZ_VERSION}, random ${versions.PROVIDER_RANDOM_VERSION}, modtm ${versions.PROVIDER_MODTM_VERSION} and time ${versions.PROVIDER_TIME_VERSION}, each zip verified after`;
}

/** The note a tool gets when its bump could not be verified: what was pinned and why it did not move. */
const toolNote = (label, from, error) => ({ label, from: from ?? '—', to: '—', reason: error?.message || String(error) });

/** The kernel.org folder git releases are published in, and its signed checksum list. */
export const GIT_RELEASES_URL = 'https://www.kernel.org/pub/software/scm/git/';
export const GIT_SUMS_URL = `${GIT_RELEASES_URL}sha256sums.asc`;
/** curl's one-page summary of its newest release: version, download address and the tarball's SHA256. */
export const CURL_INFO_URL = 'https://curl.se/info';

/**
 * The newest git release in kernel.org's folder listing. Only
 * `git-<x.y.z>.tar.gz` names count, so a release candidate
 * (`git-2.57.0-rc0.tar.gz`) never does.
 */
export function newestKernelOrgGit(listing) {
  return newest([...String(listing).matchAll(/\bgit-(\d+\.\d+\.\d+)\.tar\.gz\b/g)].map((m) => m[1]));
}

/** One `Name: value` field of curl.se/info, or null. */
function curlInfoField(info, name) {
  return String(info).match(new RegExp(`^${name}:[ \\t]*(\\S+)[ \\t]*$`, 'mi'))?.[1] ?? null;
}

/** The newest curl release curl.se/info names (a plain x.y.z only). */
export function newestCurlInfo(info) {
  const version = curlInfoField(info, 'Version');
  return /^\d+\.\d+\.\d+$/.test(version ?? '') ? version : null;
}

/**
 * The SHA256 curl.se/info gives for `file`, only when the page still names
 * `target` and its download line is that file, so a page that moved on to a
 * newer release between the two reads is never taken for the older one.
 */
export function curlInfoSha256(info, file, target) {
  if (curlInfoField(info, 'Version') !== target) return null;
  if (curlInfoField(info, 'Download') !== `https://curl.se/download/${file}`) return null;
  const hex = curlInfoField(info, 'sha256');
  return /^[0-9a-f]{64}$/.test(hex ?? '') ? hex : null;
}

/**
 * The tools whose release index, checksum file and versions.env keys share one
 * shape: the newest release from an index, and its SHA256 from a checksums file.
 * An index that is a web page rather than JSON says `indexText`; a checksum
 * that is not a `sha256sum`-style line says how to read it with `hexOf`. A
 * tool whose index must always name a release, or the run fails loudly, says
 * `mustName` (git and curl: built from source, so the image scan most likely
 * misses them; this bump keeps them current, and lab-pin-advisories.mjs reports
 * a published advisory against the pinned version).
 */
const CHECKSUMMED_TOOLS = [
  {
    key: 'terraform',
    note: 'Terraform',
    label: 'Terraform (runner target)',
    versionKey: 'TERRAFORM_VERSION',
    shaKey: 'TERRAFORM_SHA256',
    indexUrl: 'https://releases.hashicorp.com/terraform/index.json',
    newestOf: (index) => newestHashicorp(index),
    sumsUrl: (target) => `https://releases.hashicorp.com/terraform/${target}/terraform_${target}_SHA256SUMS`,
    file: (target) => `terraform_${target}_linux_amd64.zip`,
  },
  {
    key: 'kubeconform',
    note: 'kubeconform',
    label: 'kubeconform (runner target)',
    versionKey: 'KUBECONFORM_VERSION',
    shaKey: 'KUBECONFORM_SHA256',
    indexUrl: 'https://api.github.com/repos/yannh/kubeconform/releases?per_page=30',
    newestOf: (index) => newestGitHubRelease(index),
    sumsUrl: (target) => `https://github.com/yannh/kubeconform/releases/download/v${target}/CHECKSUMS`,
    file: () => 'kubeconform-linux-amd64.tar.gz',
  },
  {
    key: 'helm',
    note: 'Helm',
    label: 'Helm (runner target)',
    versionKey: 'HELM_VERSION',
    shaKey: 'HELM_SHA256',
    indexUrl: 'https://api.github.com/repos/helm/helm/releases?per_page=30',
    newestOf: (index) => newestGitHubRelease(index),
    sumsUrl: (target) => `https://get.helm.sh/helm-v${target}-linux-amd64.tar.gz.sha256sum`,
    file: (target) => `helm-v${target}-linux-amd64.tar.gz`,
  },
  {
    key: 'git',
    note: 'git',
    label: 'git (full target, built from source)',
    versionKey: 'GIT_VERSION',
    shaKey: 'GIT_SHA256',
    indexUrl: GIT_RELEASES_URL,
    indexText: true,
    mustName: true,
    newestOf: (listing) => newestKernelOrgGit(listing),
    sumsUrl: () => GIT_SUMS_URL,
    file: (target) => `git-${target}.tar.gz`,
  },
  {
    key: 'curl',
    note: 'curl',
    label: 'curl (full target, built from source)',
    versionKey: 'CURL_VERSION',
    shaKey: 'CURL_SHA256',
    indexUrl: CURL_INFO_URL,
    indexText: true,
    mustName: true,
    newestOf: (info) => newestCurlInfo(info),
    sumsUrl: () => CURL_INFO_URL,
    file: (target) => `curl-${target}.tar.gz`,
    hexOf: (info, file, target) => curlInfoSha256(info, file, target),
  },
];

/** One CHECKSUMMED_TOOLS entry's bump, or null when the pin is already the newest. */
async function checksummedToolBump(tool, env, http) {
  const target = tool.newestOf(await (tool.indexText ? http.text(tool.indexUrl) : http.json(tool.indexUrl)));
  const pinned = env[tool.versionKey];
  if (!pinned) throw new Error(`versions.env has no ${tool.versionKey} to move from`);
  if (!target) {
    // A page that names no release has changed shape, not run out of
    // releases. A tool built from source is most likely missed by the image
    // scan, so nothing else would notice it falling behind: a note, never "newest".
    if (tool.mustName) throw new Error(`${tool.indexUrl} names no ${tool.note} release this run can read; the page may have changed shape`);
    return null;
  }
  if (compareVersions(target, pinned) <= 0) return null;
  const sumsUrl = tool.sumsUrl(target);
  const file = tool.file(target);
  const sums = await http.text(sumsUrl);
  const hex = tool.hexOf ? tool.hexOf(sums, file, target) : sumsLine(sums, file);
  if (!hex) throw new Error(`${sumsUrl} has no line for ${file}`);
  return {
    key: tool.key,
    label: tool.label,
    from: pinned,
    to: target,
    edits: [envEditOf(tool.versionKey, target), envEditOf(tool.shaKey, hex)],
    evidence: [{ item: `${file} (SHA256)`, value: hex, source: sumsUrl }],
  };
}

/**
 * kubectl. A patch release of the pinned Kubernetes line is a bump. A
 * newer line is a note: the schemas kubeconform checks against
 * (KUBERNETES_JSON_SCHEMA_*) are a commit and a tree hash that no publisher
 * serves a checksum for, so a bot cannot move them with kubectl, and the
 * line is moved by hand with a test holding the two on one line (#1323). The
 * patch comes from the pinned line's own pointer, so a newer line does not
 * hide a patch release of the line in use. A newer line's note goes onto
 * `notes` only once the schema publisher has a folder for that line, because
 * until then nobody can move it (#2196); before that it goes onto `waiting`,
 * which the run reports but which does not keep the week from being clean.
 * When the publisher cannot be read, it is a note, so a week it could not
 * judge is never called clean. The bump, if any, is returned.
 */
async function kubectlBump(env, http, notes, waiting) {
  const pinned = env.KUBECTL_VERSION;
  if (!STABLE_VERSION.test(pinned ?? '')) throw new Error('versions.env has no KUBECTL_VERSION to move from');
  const line = lineOf(pinned);
  const newest = coreVersion((await http.text('https://dl.k8s.io/release/stable.txt')).trim());
  if (newest && compareVersions(lineOf(newest), line) > 0) {
    const { kind, entry } = await newLineReport({ pinned, newest, schemaDir: env.KUBERNETES_JSON_SCHEMA_DIR, http });
    (kind === 'waiting' ? waiting : notes).push(entry);
  }
  const lineUrl = `https://dl.k8s.io/release/stable-${line}.txt`;
  const target = coreVersion((await http.text(lineUrl)).trim());
  if (target && lineOf(target) !== line) throw new Error(`${lineUrl} names ${target}, which is not on the ${line} line`);
  if (!target || compareVersions(target, pinned) <= 0) return null;
  const sumsUrl = `https://dl.k8s.io/release/v${target}/bin/linux/amd64/kubectl.sha256`;
  const hex = (await http.text(sumsUrl)).trim();
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`${sumsUrl} served invalid SHA256: ${hex}`);
  return {
    key: 'kubectl',
    label: 'kubectl (full target)',
    from: pinned,
    to: target,
    edits: [envEditOf('KUBECTL_VERSION', target), envEditOf('KUBECTL_SHA256', hex)],
    evidence: [{ item: `kubectl v${target} (SHA256)`, value: hex, source: sumsUrl }],
  };
}

/** Azure CLI: the older of the newest releases in the two apt suites, so it is published in both. */
async function azureCliBump(env, http) {
  const bookwormUrl = 'https://packages.microsoft.com/repos/azure-cli/dists/bookworm/main/binary-amd64/Packages';
  const resoluteUrl = 'https://packages.microsoft.com/repos/azure-cli/dists/resolute/main/binary-amd64/Packages';
  const [bookworm, resolute] = await Promise.all([http.text(bookwormUrl), http.text(resoluteUrl)]);
  const vBookworm = newestAptVersion(bookworm, 'azure-cli');
  const vResolute = newestAptVersion(resolute, 'azure-cli');
  const target = vBookworm && vResolute && compareVersions(vBookworm, vResolute) <= 0 ? vBookworm : vResolute;
  const pinned = env.AZURE_CLI_VERSION;
  if (!target || compareVersions(target, pinned) <= 0) return null;
  return {
    key: 'azure-cli',
    label: 'Azure CLI (full target & sandbox)',
    from: pinned,
    to: target,
    edits: [envEditOf('AZURE_CLI_VERSION', target)],
    evidence: [
      {
        item: `azure-cli ${target} (Debian bookworm & Ubuntu resolute)`,
        value: target,
        source: `${bookwormUrl} and ${resoluteUrl}; verified published in both suites`,
      },
    ],
  };
}

/** One Terraform provider's bump from the registry, or null when the pin is already the newest. */
async function providerBump(key, spec, pinned, http) {
  const versionsUrl = `https://registry.terraform.io/v1/providers/${spec.namespace}/${spec.name}/versions`;
  const index = await http.json(versionsUrl);
  const candidates = (index.versions ?? [])
    .map((v) => coreVersion(v.version))
    .filter((v) => v && (!spec.line || v.startsWith(`${spec.line}.`)));
  const target = newest(candidates);
  if (!target || compareVersions(target, pinned) <= 0) return null;
  const dlUrl = `https://registry.terraform.io/v1/providers/${spec.namespace}/${spec.name}/${target}/download/linux/amd64`;
  const dl = await http.json(dlUrl);
  const hex = dl.shasum;
  if (!/^[0-9a-f]{64}$/.test(hex ?? '')) throw new Error(`${dlUrl} gave invalid shasum: ${hex}`);
  return {
    key,
    label: spec.label,
    from: pinned,
    to: target,
    edits: [envEditOf(spec.versionKey, target), envEditOf(spec.shaKey, hex)],
    evidence: [{ item: `${spec.name} v${target} (linux_amd64 SHA256)`, value: hex, source: dlUrl }],
  };
}

/**
 * Every Terraform provider's bump, with the README's mirror sentence moved in
 * the first one when any provider moved and the README was read.
 */
async function providerBumps(env, files, http, notes) {
  const nextVersions = { ...env };
  const bumps = [];
  for (const [key, spec] of Object.entries(PROVIDER_SPECS)) {
    const pinned = env[spec.versionKey];
    try {
      const bump = await providerBump(key, spec, pinned, http);
      if (!bump) continue;
      nextVersions[spec.versionKey] = bump.to;
      nextVersions[spec.shaKey] = bump.edits[1].to;
      bumps.push(bump);
    } catch (error) {
      notes.push(toolNote(spec.label, pinned, error));
    }
  }

  // If any provider moved and README_PATH was read, update the prose in README_PATH
  if (bumps.length > 0 && files[README_PATH]) {
    const prose = renderReadmeMirrorProse(nextVersions);
    bumps[0].edits.push({
      file: README_PATH,
      where: 'provider filesystem mirror prose',
      to: prose,
      apply: (t) => replaceOne(t, README_MIRROR_RE, prose, 'provider mirror prose'),
    });
  }
  return bumps;
}

export async function planImageTools({ files, http }) {
  const env = readEnv(files[VERSIONS_ENV_PATH]);
  const bumps = [];
  const notes = [];
  const waiting = [];
  // Each step's bump, or its note when it throws; the steps run one after another, in this order.
  const steps = [
    ...CHECKSUMMED_TOOLS.map((tool) => [tool.note, tool.versionKey, () => checksummedToolBump(tool, env, http)]),
    ['kubectl', 'KUBECTL_VERSION', () => kubectlBump(env, http, notes, waiting)],
    ['Azure CLI', 'AZURE_CLI_VERSION', () => azureCliBump(env, http)],
  ];
  for (const [label, versionKey, run] of steps) {
    try {
      const bump = await run();
      if (bump) bumps.push(bump);
    } catch (error) {
      notes.push(toolNote(label, env[versionKey], error));
    }
  }

  bumps.push(...(await providerBumps(env, files, http, notes)));
  const result = applyBumps(files, bumps);
  // git and curl are most likely invisible to the image scan, so a published
  // advisory against either pin is a note too, and so is a source that could
  // not be read (lab-pin-advisories.mjs).
  const advisories = await checkAdvisories({ env, applied: result.applied, http });
  return {
    files: result.files,
    applied: result.applied,
    notes: [...notes, ...result.notes, ...advisories.notes],
    waiting,
    advisories: advisories.lines,
  };
}
