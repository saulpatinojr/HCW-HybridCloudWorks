import React from 'react';
import { Clock, Terminal, Laptop, CheckCircle2 } from 'lucide-react';
import { availableLabs, LAB_SIGN_IN_PERMISSIONS, labDurationLabel } from '@/data/labs/catalogue';
import LabTerminalTranscript from './LabTerminalTranscript';

/**
 * Pre-Flight Toolchain specifications: only commands the lab image carries
 * (lab-image/Dockerfile and lab-image/versions.env) and a listed lab uses.
 */
const toolDetails = {
  terraform: ['Terraform 1.12+', 'terraform', 'IaC Synthesis & Plan Validation'],
  ansible: ['Ansible', 'ansible-playbook', 'Playbook Syntax Check'],
  az: ['Azure CLI', 'az', 'Enterprise Cloud Management'],
  kubeconform: ['Kubeconform', 'hcw-kubeconform', 'Offline manifest validation'],
  helm: ['Helm', 'helm', 'Render a chart'],
};

export const PREFLIGHT_TOOLS = Object.freeze(
  [...new Set(availableLabs.flatMap((lab) => lab.tools))].map((id) => {
    const [name, cmd, role] = toolDetails[id] ?? [id, id, 'Lab tool'];
    return { name, cmd, role };
  })
);

/**
 * Hybrid Lab Pre-Flight Card (Audit P2-2).
 * Displays time commitment (worked out from the listed labs), pre-installed toolchains, terminal simulator
 * preview, and what sign-in asks GitHub for, before launching a lab.
 *
 * @param {object} props
 * @param {boolean} [props.compact=false] When true, renders compact format for sign-in flows.
 * @param {string} [props.headingLevel='h2'] Heading tag level.
 */
export default function LabPreflightCard({ compact = false, headingLevel = 'h2' }) {
  const Heading = headingLevel;
  const duration = labDurationLabel();

  return (
    <section
      data-testid="lab-preflight-card"
      aria-labelledby="preflight-card-heading"
      className={`glass flex flex-col gap-6 rounded-xl p-6 sm:p-8 ${
        compact ? 'page-text' : 'w-full'
      }`}
    >
      <div>
        <Heading id="preflight-card-heading" className="type-card-title text-ink">
          Hybrid Lab Pre-Flight Briefing
        </Heading>
        <p className="mt-2 page-text text-ink-2">
          Every lab launches an isolated, sandboxed container workspace in your browser. Review
          duration, toolchains, and security guarantees below.
        </p>
      </div>

      {/* Trust Pills Strip */}
      <div
        data-testid="lab-preflight-trust"
        className="flex flex-wrap items-center gap-3 py-1"
        aria-label="Pre-flight trust specifications"
      >
        {duration ? (
          <span className="inline-flex items-center gap-2 rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
            <Clock className="size-4" aria-hidden="true" />
            <span data-testid="lab-preflight-duration">{duration}</span>
          </span>
        ) : null}
        <span className="inline-flex items-center gap-2 rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
          <Terminal className="size-4" aria-hidden="true" />
          Browser Terminal
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
          <Laptop className="size-4" aria-hidden="true" />
          Zero Cloud Account Required
        </span>
      </div>

      {/* Pre-installed Toolchains */}
      <div className="flex flex-col gap-2">
        <p className="m-0 font-semibold text-ink">Pre-Installed Toolchain (hcw-lab Image)</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {PREFLIGHT_TOOLS.map((tool) => (
            <div key={tool.cmd} className="flex flex-col gap-1 rounded-lg bg-low p-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden="true" />
                <span className="break-all font-mono font-semibold text-ink">{tool.cmd}</span>
              </div>
              <span className="text-sm text-ink-2">{tool.role}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Terminal Simulator Preview */}
      <div
        className="flex flex-col gap-2 rounded-lg bg-slate-950 p-4 font-mono text-sm text-slate-200"
        aria-label="Pre-flight terminal simulator preview"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <span className="text-slate-300">learner@hcw-lab:~/workspace</span>
          <span className="text-emerald-300">Example output</span>
        </div>
        <LabTerminalTranscript
          className="flex flex-col gap-1"
          noteClassName="pl-3 text-slate-300"
          passClassName="pl-3 text-emerald-300"
        />
      </div>

      {/* Privacy and Security Disclosure */}
      <div
        data-testid="lab-privacy-assurance"
        className="flex flex-col gap-2 rounded-lg bg-low p-4 text-ink-2"
      >
        <span className="font-semibold text-ink">Privacy &amp; Security Disclosure</span>
        <span>
          {LAB_SIGN_IN_PERMISSIONS} We never request cloud subscription credentials. Container
          workspaces run isolated and stop automatically after 60 minutes of inactivity.
        </span>
      </div>
    </section>
  );
}
