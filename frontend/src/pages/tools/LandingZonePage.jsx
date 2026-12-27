/**
 * `/tools/landing-zone` — build an Azure landing zone component by component
 * and read the Terraform it becomes (#668, Phase 2 of epic #657).
 *
 * Three columns once there is room (styles/pages.css, `.lz-bench`): the parts
 * of the build, the plan with its files under it, and what the chosen part is
 * for beside what the build costs. On a phone they follow one another.
 */
import React, { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { AVM_MODULES, AVM_VERIFIED_ON, emitFiles } from '@/lib/landingZone';
import {
  LZ_PRESETS,
  MULTI_CLOUD_PACKS,
  activePresetForState,
  estimateMonthlyBaseline,
} from '@/lib/landingZone/presets';
import FilterChips from '@/components/shared/FilterChips';
import { LzControls } from './landingZone/LzControls';
import { LzDiagram } from './landingZone/LzDiagram';
import { LzExplainButton } from './landingZone/LzExplainButton';
import { LzFiles } from './landingZone/LzFiles';
import { LzTeaches } from './landingZone/LzTeaches';
import { MultiCloudPreview } from './landingZone/MultiCloudPreview';
import { PresetBanner } from './landingZone/PresetBanner';
import { useLzState } from './landingZone/useLzState';

export const PAGE_TITLE = 'Landing Zone Builder';
const CANONICAL_URL = 'https://hybridcloudworks.com/tools/landing-zone';
const PATTERN_URL =
  'https://developer.hashicorp.com/validated-patterns/terraform/build-azure-lz-with-terraform';
// "Based on", the wording HashiCorp's trademark policy allows for work derived
// from its material (#1302); the page body links the pattern by its title.
export const DESCRIPTION =
  'Assemble an Azure landing zone component by component, read what each part is for, watch the diagram redraw, and download the Terraform it becomes, based on HashiCorp’s validated pattern “Use Terraform to build an Azure landing zone” and the Azure Verified Modules it uses.';

/** Where the teaches panel starts: the component every other one hangs from. */
const INITIAL_FOCUS = 'management-groups';

/** The clouds the builder draws: Azure in full, the other two as previews. */
const CLOUDS = [
  { value: 'azure', label: 'Azure (Active)' },
  { value: 'aws', label: 'AWS (Preview)' },
  { value: 'gcp', label: 'Google Cloud (Preview)' },
];

/** What the build costs before any workload runs in it, item by item. */
function CostCard({ finops }) {
  return (
    <section
      className="rounded-xl border border-border bg-card p-6"
      aria-labelledby="lz-cost-heading"
      data-testid="lz-finops-bom"
    >
      <h2 id="lz-cost-heading" className="type-card-title text-ink">
        {`What it costs: $${finops.totalMonthlyUsd} a month`}
      </h2>
      <p className="mt-2 text-ink-2">
        The fixed hourly baseline, before workload compute or per-GB data processing charges.
      </p>
      {finops.finopsAdvisories.length > 0 && (
        <div
          className="mt-4 grid gap-2 rounded-lg bg-warn-soft p-4 text-sm text-warn"
          data-testid="lz-finops-advisory"
        >
          {finops.finopsAdvisories.map((msg) => (
            <p key={msg} className="m-0">
              {msg}
            </p>
          ))}
        </div>
      )}
      <ul className="m-0 mt-4 list-none divide-y divide-border p-0">
        {finops.items.map((item) => (
          <li key={item.label} className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="m-0 font-semibold text-ink">{item.label}</p>
              <p className="m-0 text-sm text-ink-2">{item.note}</p>
            </div>
            <span className="shrink-0 font-semibold text-ink">{`$${item.monthlyUsd}/mo`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function LandingZonePage() {
  const [state, write] = useLzState();
  const [focusedId, setFocusedId] = useState(INITIAL_FOCUS);
  const selectedCloud = state?.cloud || 'azure';

  const activePreset = useMemo(() => activePresetForState(state), [state]);
  const finops = useMemo(() => estimateMonthlyBaseline(state), [state]);
  const fileCount = useMemo(() => emitFiles(state).length, [state]);

  const handleCloudSelect = (cloud) => {
    write({
      ...state,
      cloud: cloud === 'azure' ? undefined : cloud,
    });
  };

  return (
    <>
      <Helmet>
        <title>{`${PAGE_TITLE} | Hybrid Cloud Works`}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={CANONICAL_URL} />
      </Helmet>

      <div className="page-shell relative z-10 flex flex-col gap-6" data-testid="landing-zone-page">
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <h1 id="landing-zone-heading" className="type-page-title text-ink">
              {PAGE_TITLE}
            </h1>
            <p className="type-lead mt-2 text-ink-2">
              Turn parts on and off, watch the plan redraw, and take the Terraform with you. Nothing
              here touches a tenant.
            </p>
          </div>
          <div data-testid="lz-cloud-bar">
            <div data-testid="lz-cloud-switcher">
              <FilterChips
                label="Cloud target"
                options={CLOUDS}
                value={selectedCloud}
                onChange={handleCloudSelect}
              />
            </div>
          </div>
        </header>

        {selectedCloud !== 'azure' ? (
          <MultiCloudPreview
            pack={MULTI_CLOUD_PACKS[selectedCloud]}
            onReturn={() => handleCloudSelect('azure')}
            state={state}
            write={write}
          />
        ) : (
          <>
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Start from"
              data-testid="lz-preset-bar"
            >
              <span className="mr-2 font-semibold text-ink">Start from</span>
              {LZ_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => write(preset.state)}
                  aria-pressed={activePreset?.id === preset.id}
                  title={preset.badge}
                  className="min-h-11 rounded-btn border border-border bg-card px-4 font-semibold text-ink transition-colors hover:bg-mid aria-pressed:border-transparent aria-pressed:bg-soft aria-pressed:text-on-soft"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {activePreset && <PresetBanner preset={activePreset} />}

            <div className="lz-bench">
              <div className="lz-parts">
                <LzControls
                  state={state}
                  write={write}
                  focusedId={focusedId}
                  onFocus={setFocusedId}
                />
              </div>

              <div>
                <LzDiagram
                  state={state}
                  focusedId={focusedId}
                  onFocus={setFocusedId}
                  facts={
                    <dl
                      className="m-0 flex flex-wrap gap-x-8 gap-y-2"
                      data-testid="lz-telemetry-strip"
                    >
                      {[
                        ['Each month', `$${finops.totalMonthlyUsd}/mo`],
                        ['Terraform', `${fileCount} files`],
                        ['Peered spokes', finops.totalSpokes],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-sm text-ink-2">{label}</dt>
                          <dd className="m-0 text-xl font-semibold text-ink">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  }
                />
                <LzFiles state={state} />
              </div>

              <div className="lz-about">
                <LzTeaches
                  state={state}
                  componentId={focusedId}
                  explain={<LzExplainButton state={state} componentId={focusedId} />}
                />
                <CostCard finops={finops} />
              </div>
            </div>

            <section aria-labelledby="landing-zone-how" className="max-w-prose">
              <h2 id="landing-zone-how" className="type-section-title mb-3 text-ink">
                How the builder works
              </h2>
              <p className="text-ink-2">
                Assemble an Azure landing zone one component at a time. Tick a component to add it
                and its dependencies come with it; untick one and everything that needs it leaves
                too. Each component explains what it is for and what breaks without it, the diagram
                redraws as you build, and the Terraform beneath is based on HashiCorp&rsquo;s
                validated pattern{' '}
                <a
                  href={PATTERN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link underline underline-offset-2"
                >
                  &ldquo;Use Terraform to build an Azure landing zone&rdquo;
                </a>{' '}
                using the current Azure Verified Modules, pinned on {AVM_VERIFIED_ON}. The whole
                build is in this page&rsquo;s address, so a landing zone is a link you can send.
              </p>
            </section>

            <section aria-labelledby="landing-zone-modules" className="max-w-prose">
              <h2 id="landing-zone-modules" className="type-section-title mb-3 text-ink">
                The modules behind the files
              </h2>
              <p className="mb-3 text-ink-2">
                Four Azure Verified Modules, each pinned to the latest release the Terraform
                Registry listed on {AVM_VERIFIED_ON}. The archived hub-networking pattern module is
                never emitted, and the application landing zone pattern module is not called because
                it had no published release on that date: a landing zone is a subscription placement
                plus a spoke from the virtual network module instead.
              </p>
              <ul className="flex flex-col gap-1">
                {Object.values(AVM_MODULES).map((mod) => (
                  <li key={mod.name} className="flex flex-wrap gap-x-2">
                    <a
                      href={mod.registry}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all font-mono text-sm text-link underline underline-offset-2"
                    >
                      {mod.source}
                    </a>
                    <span className="text-ink-2">version {mod.version}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </>
  );
}
