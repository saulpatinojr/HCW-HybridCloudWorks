/**
 * When a kubectl finding may be waived (#2196), for scan-waivers.mjs.
 *
 * kubectl moves to a new Kubernetes line only together with the schemas
 * kubeconform checks against (KUBERNETES_JSON_SCHEMA_* in lab-image/versions.env;
 * a test holds the two on one line). So a kubectl finding waits on someone
 * else only when its fix is on a newer line than the pinned one AND
 * kubernetes-json-schema has not published that line's schemas yet. A fix on
 * the pinned line is the weekly bump's to make, never a waiver.
 *
 * What this can check offline, and what it cannot:
 * - Which findings: the person renewing lists the finding ids they checked
 *   (--kubectl-cves); no other kubectl finding is waived.
 * - The newer line: they name the kubectl release that fixes them
 *   (--kubectl-fixed-in), and it must be on a newer line than the pinned
 *   KUBECTL_VERSION. For a finding in a Kubernetes Go module (k8s.io/...),
 *   no fixed version Trivy gives may be on the pinned line, and one must be
 *   on exactly the named release's line. A finding in Go itself (`stdlib`)
 *   names Go versions, which say nothing about the Kubernetes line, so for
 *   those the list and the named release are the evidence.
 * - The schemas: not read here. Giving --kubectl-fixed-in is the person's
 *   statement that they checked kubernetes-json-schema has no folder for that
 *   line (the weekly run's "Waiting, not counted" line says the same), and
 *   the waiver's statement says renewal must check again. Without the flag no
 *   kubectl finding is waived.
 *
 * The second case (2026-12-31): kubectl can also wait on Kubernetes itself.
 * A finding in a Go module kubectl is built with (golang.org/x/net, say) is
 * fixed only by a new kubectl. When the pinned kubectl is already the newest
 * stable release, there is nothing to move to. The person renewing states
 * that with --kubectl-newest, naming the version they read at
 * https://dl.k8s.io/release/stable.txt; it must be exactly the pinned one, so
 * the waiver ends with the next bump. The finding must be on their list too,
 * and one in Kubernetes' own modules is never waived this way.
 *
 * Any other case returns null, so the generator refuses to waive the finding.
 */

const STABLE = /^\d+\.\d+\.\d+$/;
const lineOf = (version) => version.split('.').slice(0, 2).join('.');
const minorOf = (version) => version.split('.').slice(0, 2).map(Number);

/** True when `version` is on a newer Kubernetes line than `pinned`. */
function onNewerLine(version, pinned) {
  const [a, b] = [minorOf(version), minorOf(pinned)];
  return a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
}

/**
 * The Kubernetes release a Go module version stands for: k8s.io/kubernetes
 * v1.38.0 is 1.38.0, and the staging modules (k8s.io/client-go and the like)
 * number v0.38.0 for the same release. Null for anything else.
 */
export function kubernetesVersionOf(version) {
  const m = /^v?(0|1)\.(\d+)\.(\d+)$/.exec(String(version ?? '').trim());
  return m ? `1.${m[2]}.${m[3]}` : null;
}

/**
 * For a Kubernetes module finding: no fixed version Trivy gives is on the
 * pinned line (or older), and one is on exactly the named release's line.
 */
function moduleFixedOnNamedLine(finding, pinned, fixedIn) {
  const fixes = String(finding?.FixedVersion ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(kubernetesVersionOf);
  if (fixes.length === 0 || fixes.some((k8s) => k8s === null || !onNewerLine(k8s, pinned))) return false;
  return fixes.some((k8s) => lineOf(k8s) === lineOf(fixedIn));
}

/** Go itself (only by the renewer's list), or one of Kubernetes' own modules fixed on the named line. */
function fixedOnlyOnNamedLine(finding, pinned, fixedIn) {
  const pkg = String(finding?.PkgName ?? '');
  if (pkg === 'stdlib') return true;
  return pkg.startsWith('k8s.io/') && moduleFixedOnNamedLine(finding, pinned, fixedIn);
}

/** In software kubectl is built with, and the pinned kubectl is the newest release there is. */
function waitsOnNextKubectl(finding, { pinned, newest, cves = [] }) {
  if (!STABLE.test(newest ?? '') || newest !== pinned) return false;
  const pkg = String(finding?.PkgName ?? '');
  if (pkg === '' || pkg.startsWith('k8s.io/')) return false;
  return cves.includes(finding?.VulnerabilityID);
}

/**
 * The waiver reason for one kubectl finding, or null when it must not be
 * waived: its id must be in the renewer's checked list (`cves`), and either
 * the pinned kubectl is the newest release (`newest`), or the named release
 * (`fixedIn`) is on a newer line than the pin and the finding is in Go itself
 * or in a Kubernetes module fixed on that line.
 */
export function kubectlReason(finding, { pinned, fixedIn, newest, cves = [] } = {}) {
  if (waitsOnNextKubectl(finding, { pinned, newest, cves })) {
    return `Waits on Kubernetes: kubectl ${pinned} is the newest Kubernetes release and was built with this Go module.`;
  }
  if (!STABLE.test(pinned ?? '') || !STABLE.test(fixedIn ?? '') || !onNewerLine(fixedIn, pinned)) return null;
  if (!cves.includes(finding?.VulnerabilityID) || !fixedOnlyOnNamedLine(finding, pinned, fixedIn)) return null;
  return `Waits on kubernetes-json-schema: kubectl ${fixedIn} fixes this on the ${lineOf(fixedIn)} line, and the lab moves kubectl from the ${lineOf(pinned)} line only together with that line's schemas for kubeconform, which kubernetes-json-schema had not published; a renewal checks that publisher again.`;
}
