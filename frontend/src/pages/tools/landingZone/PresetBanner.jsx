/**
 * The strip above the landing zone builder that names the preset the
 * current selection matches, with a link to that preset's blueprint. Shown
 * by the Azure workbench and by the AWS and Google Cloud preview alike.
 */
import React from 'react';
import { Link } from 'react-router';

export function PresetBanner({ preset }) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-low p-4"
      data-testid="lz-preset-banner"
    >
      <p className="m-0 text-ink-2">
        <span className="font-semibold text-ink">
          {preset.label} ({preset.badge}):
        </span>{' '}
        {preset.summary}
      </p>
      <Link to={preset.blueprintSlug} className="font-semibold text-link hover:underline">
        {`Read blueprint: ${preset.blueprintTitle}`}
      </Link>
    </div>
  );
}
