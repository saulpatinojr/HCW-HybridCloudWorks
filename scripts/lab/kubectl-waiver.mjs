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
 * - The newer line: the person renewing names the kubectl release that fixes
 *   the findings (--kubectl-fixed-in), and it must be on a newer line than
 *   the pinned KUBECTL_VERSION. For a finding in a Kubernetes Go module
 *   (k8s.io/...), every fixed version Trivy gives must also be on a newer line.
 *   A finding in Go itself (`stdlib`) names Go versions, which say nothing
 *   about the Kubernetes line, so for those the named release is the evidence.
 * - The schemas: not read here. Giving --kubectl-fixed-in is the person's
 *   statement that they checked kubernetes-json-schema has no folder for that
 *   line (the weekly run's "Waiting, not counted" line says the same), and
 *   the waiver's statement says renewal must check again. Without the flag no
 *   kubectl finding is waived.
 * A finding in any other Go module is never waived here. Any other case
 * returns null, so the generator refuses to waive the finding.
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

/** Each fixed version Trivy gives for a Kubernetes module is on a newer line than the pin. */
function moduleFixesOnNewerLine(finding, pinned) {
  const fixes = String(finding?.FixedVersion ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return fixes.length > 0 && fixes.every((fix) => {
    const k8s = kubernetesVersionOf(fix);
    return k8s !== null && onNewerLine(k8s, pinned);
  });
}

/** The waiver reason for one kubectl finding, or null when it must not be waived. */
export function kubectlReason(finding, { pinned, fixedIn } = {}) {
  if (!STABLE.test(pinned ?? '') || !STABLE.test(fixedIn ?? '') || !onNewerLine(fixedIn, pinned)) return null;
  // Only Go itself and Kubernetes' own modules: a fix in any other module
  // (golang.org/x/net, say) is not tied to the Kubernetes line, so it is not
  // waived on the strength of the named release.
  const pkg = String(finding?.PkgName ?? '');
  if (pkg !== 'stdlib' && !(pkg.startsWith('k8s.io/') && moduleFixesOnNewerLine(finding, pinned))) return null;
  return `Waits on kubernetes-json-schema: kubectl ${fixedIn} fixes this on the ${lineOf(fixedIn)} line, and the lab moves kubectl from the ${lineOf(pinned)} line only together with that line's schemas for kubeconform, which kubernetes-json-schema had not published; a renewal checks that publisher again.`;
}
