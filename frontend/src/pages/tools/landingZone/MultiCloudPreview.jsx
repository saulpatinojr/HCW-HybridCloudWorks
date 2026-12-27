import React, { useMemo } from 'react';
import { Link } from 'react-router';
import {
  addComponent,
  estimateMonthlyBaseline,
  MULTI_CLOUD_PRESETS,
  removeWithDependents,
} from '@/lib/landingZone';
import { activePresetForState } from '@/lib/landingZone/presets';
import { LzDiagram } from './LzDiagram';
import { LzFiles } from './LzFiles';
import { PresetBanner } from './PresetBanner';

/**
 * Architecture Presets bar with active badge and direct blueprint links.
 */
function PresetBar({ presets, activePreset, onSelectPreset, shortLabel }) {
  if (!presets || presets.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 ">
      <h3 className="font-semibold text-ink">Architecture presets ({shortLabel})</h3>
      <div className="flex flex-wrap items-center gap-2">
        {presets.map((preset) => {
          const isActive = activePreset?.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`lz-preset-${preset.id}`}
              onClick={() => onSelectPreset(preset)}
              aria-pressed={isActive}
              className={`inline-flex min-h-11 items-center gap-2 rounded-btn border px-4 font-semibold transition-colors ${
                isActive
                  ? 'border-transparent bg-soft text-on-soft'
                  : 'border-border bg-card text-ink hover:bg-mid'
              }`}
            >
              <span>{preset.label}</span>
              <span className="font-normal">({preset.badge})</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Live FinOps Standing Cost Floor Strip strictly aligned with FOCUS 1.4.
 */
function FinopsCard({ finops, selectedCount }) {
  const hasItems = finops.items && finops.items.length > 0;
  const hasAdvisories = finops.finopsAdvisories && finops.finopsAdvisories.length > 0;

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-low p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-ink">Est. Standing Baseline:</span>
          <span className="text-xl font-semibold text-ink">
            ${finops.totalMonthlyUsd.toLocaleString()}/mo
          </span>
        </div>
        <div className="text-ink-2">
          {finops.totalSpokes} Connected Spoke{finops.totalSpokes === 1 ? '' : 's'}, {selectedCount}{' '}
          Platform Components Active
        </div>
      </div>

      {hasItems && (
        <div className="rounded-lg bg-card p-4" data-testid="lz-finops-bom">
          <div className="mb-2 font-semibold text-ink">
            Itemized Baseline Breakdown (FOCUS 1.4 Specification)
          </div>
          <div className="divide-y divide-border">
            {finops.items.map((item, idx) => (
              <div key={idx} className="py-2 flex items-start justify-between gap-3">
                <div className="flex flex-col">
                  <span className="font-semibold text-ink">{item.label}</span>
                  {item.note && <span className="text-sm text-ink-2">{item.note}</span>}
                </div>
                <span className="shrink-0 font-semibold text-ink">${item.monthlyUsd}/mo</span>
              </div>
            ))}
          </div>
          {hasAdvisories && (
            <div
              className="mt-3 pt-2 border-t border-border flex flex-col gap-2"
              data-testid="lz-finops-advisories"
            >
              {finops.finopsAdvisories.map((adv, idx) => (
                <p key={idx} className="m-0 rounded-md bg-warn-soft p-3 text-warn">
                  {adv}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One spoke count: a label, a number box from 0 to 5 bound to
 * `state.options[optionKey]` (1 when unset), and a short description.
 */
function SpokeCountField({ id, label, optionKey, state, onSpokeCountChange, description }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold text-ink">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="number"
          min="0"
          max="5"
          value={state.options?.[optionKey] ?? 1}
          onChange={(e) => onSpokeCountChange(optionKey, e.target.value)}
          className="h-11 w-20 rounded-md border border-input bg-card px-3 text-base text-ink"
        />
        <span className="text-ink-2">{description}</span>
      </div>
    </div>
  );
}

/**
 * Spoke capacity scaling and region knobs.
 */
function SpokeKnobs({ state, cloudId, onSpokeCountChange }) {
  const corpDesc = cloudId === 'aws' ? 'Private Workload VPCs' : 'Private Service Projects';
  const onlineDesc = cloudId === 'aws' ? 'Public Ingress VPCs' : 'Public Service Projects';
  const defaultRegion = cloudId === 'aws' ? 'us-east-1' : 'us-central1';
  const region = state.options?.location || defaultRegion;

  return (
    <div className="rounded-xl border border-border bg-card p-6">
      <h3 className="mb-3 font-semibold text-ink">Workload Spoke Capacity & Topology Knobs</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <SpokeCountField
          id="lz-multi-corp"
          label="Private Corp Spokes (1..5):"
          optionKey="corpCount"
          state={state}
          onSpokeCountChange={onSpokeCountChange}
          description={corpDesc}
        />

        <SpokeCountField
          id="lz-multi-online"
          label="Public Online Spokes (1..5):"
          optionKey="onlineCount"
          state={state}
          onSpokeCountChange={onSpokeCountChange}
          description={onlineDesc}
        />

        <div className="flex flex-col gap-2">
          <label htmlFor="lz-multi-region" className="font-semibold text-ink">
            Primary Cloud Region:
          </label>
          <div className="flex h-11 items-center rounded-md bg-mid px-3 text-ink">{region}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * 8 Canonical Components Grid with Interactive Toggles.
 */
function ComponentsGrid({ pack, state, onToggleComponent }) {
  return (
    <div>
      <h3 className="mb-3 font-semibold text-ink">
        Universal 8-Component Architecture ({pack.shortLabel})
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {pack.componentsMapping?.map((comp) => {
          const isTicked = state.selected?.includes(comp.id);
          return (
            <button
              key={comp.id}
              type="button"
              onClick={() => onToggleComponent(comp.id)}
              className={`flex w-full cursor-pointer flex-col justify-between rounded-lg border p-4 text-left transition-colors ${
                isTicked
                  ? 'border-transparent bg-soft text-on-soft'
                  : 'border-border bg-card text-ink-2 hover:bg-mid'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-1">
                  <div className="text-sm">{comp.id}</div>
                  <span className="text-sm font-semibold">{isTicked ? 'Enabled' : 'Optional'}</span>
                </div>
                <div className="mb-1 font-semibold text-ink">{comp.name}</div>
                <p className="m-0">{comp.desc}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Multi-Cloud Landing Zone Architecture Preview & Workbench component.
 */
export function MultiCloudPreview({
  pack,
  onReturn,
  state: parentState,
  write,
  focusedId = 'management-groups',
  setFocusedId,
}) {
  const cloudId = pack?.id;
  const state = useMemo(
    () => ({
      ...(parentState || {}),
      cloud: cloudId,
    }),
    [parentState, cloudId]
  );

  const activePreset = useMemo(() => activePresetForState(state), [state]);
  const finops = useMemo(() => estimateMonthlyBaseline(state), [state]);

  if (!pack) return null;

  const presets = MULTI_CLOUD_PRESETS[cloudId] || [];

  const handleToggleComponent = (compKey) => {
    if (!write) return;
    const isCurrentlySelected = state.selected?.includes(compKey);
    const nextState = isCurrentlySelected
      ? removeWithDependents(state, compKey)
      : addComponent(state, compKey);
    write({ ...nextState, cloud: cloudId });
  };

  const handleSelectPreset = (preset) => {
    if (!write) return;
    write({ ...preset.state, cloud: cloudId });
  };

  const handleSpokeCountChange = (optionKey, count) => {
    if (!write) return;
    const val = Math.max(0, Math.min(5, Number(count) || 0));
    const nextOptions = { ...(state.options || {}), [optionKey]: val };
    const currentSelected = new Set(state.selected || []);
    const compId = optionKey === 'corpCount' ? 'corp' : 'online';
    if (val > 0) {
      currentSelected.add(compId);
    } else {
      currentSelected.delete(compId);
    }
    write({
      ...state,
      cloud: cloudId,
      selected: [...currentSelected],
      options: nextOptions,
    });
  };

  return (
    <div className="flex flex-col gap-6" data-testid="lz-cloud-preview">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="type-section-title text-ink">{pack.label} Landing Zone Architecture</h2>
          <p className="text-ink-2 mt-1">{pack.description}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to={pack.blueprintSlug}
            className="inline-flex min-h-12 items-center rounded-btn bg-primary px-6 font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Explore Blueprints
          </Link>
          <button
            type="button"
            onClick={onReturn}
            className="min-h-12 rounded-btn border border-border bg-card px-6 font-semibold text-ink transition-colors hover:bg-mid"
          >
            Return to Azure Workbench
          </button>
        </div>
      </div>

      {/* Blueprint Context Banner when build matches a known preset */}
      {activePreset && <PresetBanner preset={activePreset} />}

      {/* Architecture Presets Bar */}
      <PresetBar
        presets={presets}
        activePreset={activePreset}
        onSelectPreset={handleSelectPreset}
        shortLabel={pack.shortLabel}
      />

      {/* FinOps Standing Cost Floor Strip with FOCUS 1.4 */}
      <FinopsCard finops={finops} selectedCount={state.selected?.length || 0} />

      {/* Workload Spokes Scaling & Region Knobs */}
      <SpokeKnobs state={state} cloudId={cloudId} onSpokeCountChange={handleSpokeCountChange} />

      {/* 8 Canonical Components Grid with Interactive Toggles */}
      <ComponentsGrid pack={pack} state={state} onToggleComponent={handleToggleComponent} />

      {/* Interactive Topology Diagram */}
      <LzDiagram
        state={state}
        focusedId={focusedId}
        onFocus={(id) => setFocusedId && setFocusedId(id)}
      />

      {/* Generated Multi-Cloud Terraform HCL Files */}
      <LzFiles state={state} />

      {/* Pinned Modules Specs */}
      <div>
        <h3 className="mb-2 font-semibold text-ink">Pinned Terraform Registry Modules</h3>
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border bg-low text-ink">
                <th className="p-3">Module Source</th>
                <th className="p-3">Pinned Version</th>
                <th className="p-3">Platform Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pack.pinnedModules?.map((mod) => (
                <tr key={mod.name}>
                  <td className="p-3 font-semibold text-ink">{mod.name}</td>
                  <td className="p-3 text-link">{mod.version}</td>
                  <td className="p-3 font-sans text-ink-2">{mod.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
