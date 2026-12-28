import React from 'react';
import { Palette } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NODE_TYPES } from './graphModel';
import { DEFAULT_APPEARANCE, PALETTES, THEME_PALETTES } from './mapPreferences';
/**
 * The map's Appearance settings. `palette` is the scheme the map draws now:
 * the owner's choice, or, under Automatic (no choice, `value.palette` null),
 * the one for the portal's theme (#1987).
 */
export default function MapAppearance({ value, palette: drawn, onChange }) {
  const palette = PALETTES[drawn];
  const automatic = PALETTES[THEME_PALETTES.light];
  const automaticDark = PALETTES[THEME_PALETTES.dark];
  return (
    <details className="relative text-sm">
      <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-md border px-3 font-medium hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Palette className="h-4 w-4" aria-hidden="true" />
        Appearance
      </summary>
      <div className="absolute left-0 top-full z-30 mt-2 max-h-[60dvh] w-[min(22rem,calc(100vw-4rem))] overflow-y-auto rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg sm:left-auto sm:right-0">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Canvas palette</legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={value.palette === null}
              aria-describedby="map-palette-automatic"
              onClick={() => onChange({ ...value, palette: null, colors: {} })}
              className="rounded-md border px-3 py-2 text-sm aria-pressed:ring-2 aria-pressed:ring-primary"
              style={{ background: palette.background, color: palette.text }}
            >
              Automatic
            </button>
            {Object.entries(PALETTES).map(([key, theme]) => (
              <button
                type="button"
                key={key}
                aria-pressed={value.palette === key}
                onClick={() => onChange({ ...value, palette: key, colors: {} })}
                className="rounded-md border px-3 py-2 text-sm aria-pressed:ring-2 aria-pressed:ring-primary"
                style={{ background: theme.background, color: theme.text }}
              >
                {theme.label}
              </button>
            ))}
          </div>
          <p id="map-palette-automatic" className="mb-4 mt-2 text-sm text-muted-foreground">
            Automatic follows the portal: {automaticDark.label} in the dark theme, {automatic.label}{' '}
            in the light one. A scheme you pick stays in both.
          </p>
        </fieldset>
        <label className="mb-4 block space-y-2 font-semibold text-base">
          Label size · {value.fontSize} px
          <input
            aria-label="Map label size"
            type="range"
            min="9"
            max="14"
            step="1"
            className="block w-full"
            value={value.fontSize}
            onChange={(e) => onChange({ ...value, fontSize: Number(e.target.value) })}
          />
          <span className="block font-normal text-muted-foreground">
            Text stays this size when zooming.
          </span>
        </label>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Colors by type</legend>
          <div className="flex flex-wrap gap-3">
            {Object.entries(NODE_TYPES).map(([type, info]) => (
              <label key={type} className="flex flex-col items-center gap-1 text-base">
                <input
                  type="color"
                  aria-label={`${info.label} color`}
                  className="h-7 w-8 cursor-pointer rounded-md border border-input p-0.5"
                  value={value.colors[type] || palette.nodes[type]}
                  onChange={(e) =>
                    // Shown at once: these colours are only drawn by type.
                    onChange({
                      ...value,
                      colourBy: 'type',
                      colors: { ...value.colors, [type]: e.target.value },
                    })
                  }
                />
                {info.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => onChange({ ...DEFAULT_APPEARANCE })}
        >
          Reset appearance
        </Button>
      </div>
    </details>
  );
}
