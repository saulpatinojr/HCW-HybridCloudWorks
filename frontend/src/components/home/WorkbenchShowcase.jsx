import React from 'react';
import { Link } from 'react-router';
import { routes } from '@/lib/routeFactory';
import LabTerminalTranscript from '@/components/labs/LabTerminalTranscript';
import { LAB_ACCESS_RULE, labDurationLabel } from '@/data/labs/catalogue';
import PageSection from '@/components/shared/PageSection';
import LandingZoneStage from '@/components/home/LandingZoneStage';
import MoreLink from '@/components/shared/MoreLink';
import { Button } from '@/components/ui/button';
// The Builder's own default figure, held to the Builder's sum by a test
// (this card once said $482 while the Builder said $1,151).
import { DEFAULT_BUILD_FLOOR_USD } from '@/lib/landingZone/defaultFloor';

/** Whole dollars with a thousands comma: 1151 becomes "$1,151". */
function formatUsd(amount) {
  return `$${amount.toLocaleString('en-US')}`;
}

/**
 * The two workbenches (Audit P1-2): the browser labs, as the terminal they
 * are, and the Landing Zone Builder, with its default build drawn to try.
 */
export default function WorkbenchShowcase() {
  // Worked out from the listed labs, so the card never states a time the
  // catalogue does not hold; no number at all when no lab is listed.
  const duration = labDurationLabel();
  return (
    <div data-testid="workbench-showcase">
      <PageSection
        title="Engineered Workbenches. Zero Local Setup."
        lead="Design production topologies with verified Infrastructure-as-Code modules or troubleshoot enterprise environments in isolated browser container labs."
      >
        <div className="home-lab" data-testid="workbench-card-labs">
          <div>
            <h3 className="type-section-title">Ephemeral Container Browser Labs</h3>
            <p className="mt-4 max-w-[52ch]">
              Validate enterprise Terraform modules and syntax-check Ansible playbooks directly in
              your browser. Each lab spins up an isolated VS Code container with pre-installed CLI
              toolchains and zero cloud credential requirements.
            </p>
            <ul className="mt-4 list-disc pl-6">
              <li data-testid="workbench-lab-duration">
                {duration ? `${duration}, with` : 'Guided labs with'} zero local setup and zero
                cloud bill
              </li>
              <li>az and terraform are ready when it opens</li>
              <li data-testid="workbench-lab-access">{LAB_ACCESS_RULE}</li>
            </ul>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link
                to="/education/labs"
                className="home-lab-button inline-flex min-h-12 items-center rounded-btn px-6 font-semibold no-underline"
              >
                Launch Browser Labs
              </Link>
            </div>
          </div>
          <div className="home-lab-terminal font-mono text-sm">
            <p className="m-0 mb-4 text-slate-300">Example output</p>
            <LabTerminalTranscript
              className="flex flex-col gap-2 leading-6"
              noteClassName="text-slate-300"
              passClassName="text-emerald-400"
            />
          </div>
        </div>

        <div
          className="home-builder mt-6 grid gap-6 rounded-xl bg-soft p-6 text-on-soft xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:items-center lg:p-12"
          data-testid="workbench-card-landing-zone"
        >
          <div>
            <h3 className="type-section-title">Landing Zone Builder</h3>
            <p className="mt-4 max-w-[70ch]">
              Assemble enterprise hub-and-spoke landing zones component by component. Generate Azure
              Verified Modules (AVM) Terraform code with live topology visualization and real-time
              FOCUS 1.4 monthly standing cost estimates.
            </p>
            <p className="mt-3 font-semibold">
              Standing cost floor, default build: {formatUsd(DEFAULT_BUILD_FLOOR_USD)}/mo
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
              <Button asChild>
                <Link to="/tools/landing-zone">Launch Landing Zone Builder</Link>
              </Button>
              <MoreLink to={routes.architectureDesigns('azure')}>Browse Blueprints</MoreLink>
            </div>
          </div>
          <LandingZoneStage />
        </div>
      </PageSection>
    </div>
  );
}
