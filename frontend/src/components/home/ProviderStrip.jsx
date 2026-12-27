import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { routes } from '@/lib/routeFactory';
import ProviderLogo from '@/components/shared/ProviderLogo';
import {
  PROVIDER_GUIDE,
  PROVIDER_GUIDE_DEFAULT,
  PROVIDER_GUIDE_ROWS,
  websiteLinkLabel,
} from './providerGuide';

/**
 * The home page's provider strip: nine providers, each on its own tint, and a frame
 * below them that says what the provider you point at is and how this site
 * uses it (owner request 2026-09-28). The text is in `providerGuide.js`.
 *
 * THE FRAME NEVER CHANGES HEIGHT. Every text it can show — the default line
 * and all nine descriptions — is rendered into the same grid cell, invisible
 * and hidden from assistive technology, and the visible text sits in that
 * cell too. The cell is therefore as tall as the longest text at whatever
 * width the page has, so switching providers cannot move anything below it,
 * and no script has to measure.
 *
 * STICKY. The last provider pointed at stays shown; moving the pointer off it
 * does not clear the frame, so it can travel down to the frame's link. A
 * short hover intent keeps a pointer that is only passing over another
 * provider on its way there from taking the frame over.
 *
 * TOUCH. A label is a link to the provider's hub, and a tap on a link follows
 * it, so the first tap on a provider that is not already shown shows it
 * instead, and a second tap follows the link. A mouse click and the keyboard
 * always follow the link; the keyboard shows the frame on focus.
 *
 * ANNOUNCED, NOT FOCUSED. The visible text is a polite live region, mounted
 * with the page so its changes are announced. Nothing here moves focus or
 * holds it: the frame's one link sits in the normal tab order after the
 * providers.
 */

/** How long a pointer must rest on a provider before it takes the frame. */
export const HOVER_INTENT_MS = 90;

/** Every text the frame can show, for the invisible copies that size it. */
const FRAME_TEXTS = [PROVIDER_GUIDE_DEFAULT, ...PROVIDER_GUIDE.map((entry) => entry.description)];

/** Each platform's own pale tint, and the edge that marks the one shown below. */
const TILES = {
  azure: { '--tile': '#e1f3ff', '--tile-edge': '#0083bf' },
  aws: { '--tile': '#ffe4c2', '--tile-edge': '#cc7a00' },
  gcp: { '--tile': '#fbeae7', '--tile-edge': '#db4437' },
  vmware: { '--tile': '#d2eefc', '--tile-edge': '#0083c4' },
  github: { '--tile': '#eaeef2', '--tile-edge': '#5b6169' },
  finops: { '--tile': '#d1fae5', '--tile-edge': '#059669' },
  terraform: { '--tile': '#eaddff', '--tile-edge': '#7b42bc' },
  docker: { '--tile': '#d6e3fc', '--tile-edge': '#1d63ed' },
  ansible: { '--tile': '#fcd6d6', '--tile-edge': '#ee0000' },
};

export default function ProviderStrip() {
  const [selected, setSelected] = useState(null);
  const hoverTimer = useRef(null);
  // The provider whose next click a touch or pen press has claimed, so the
  // tap shows the frame rather than leaving the page.
  const heldClick = useRef(null);

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const active = PROVIDER_GUIDE.find((entry) => entry.provider === selected) ?? null;

  const handlersFor = (provider) => ({
    onMouseEnter: () => {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = setTimeout(() => setSelected(provider), HOVER_INTENT_MS);
    },
    onMouseLeave: () => clearTimeout(hoverTimer.current),
    onFocus: () => {
      clearTimeout(hoverTimer.current);
      setSelected(provider);
    },
    onPointerDown: (event) => {
      heldClick.current =
        event.pointerType && event.pointerType !== 'mouse' && selected !== provider
          ? provider
          : null;
    },
    onClick: (event) => {
      if (heldClick.current === provider) {
        event.preventDefault();
        clearTimeout(hoverTimer.current);
        setSelected(provider);
      }
      heldClick.current = null;
    },
  });

  return (
    <section aria-label="Provider hubs">
      <div className="home-platforms">
        {PROVIDER_GUIDE_ROWS.map((row, rowIndex) => (
          <ul key={row[0].provider} data-testid={`provider-row-${rowIndex + 1}`}>
            {row.map((entry) => {
              const isSelected = entry.provider === selected;
              return (
                <li key={entry.provider}>
                  <Link
                    to={routes.landing(entry.provider)}
                    aria-label={`${entry.label} hub`}
                    data-selected={isSelected || undefined}
                    className="home-platform"
                    style={TILES[entry.provider]}
                    {...handlersFor(entry.provider)}
                  >
                    <span className="home-platform-logo">
                      <ProviderLogo
                        provider={entry.provider}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none';
                        }}
                      />
                    </span>
                    {entry.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
      </div>

      <ProviderGuideFrame active={active} />
    </section>
  );
}

function ProviderGuideFrame({ active }) {
  const label = active ? websiteLinkLabel(active) : null;
  return (
    <div
      data-testid="provider-guide"
      className="mt-4 flex w-full items-end gap-4 rounded-xl bg-low px-6 py-4"
    >
      <div className="grid flex-1">
        {FRAME_TEXTS.map((text) => (
          <p key={text} aria-hidden="true" className="invisible m-0 max-w-[80ch] [grid-area:1/1]">
            {text}
          </p>
        ))}
        <p
          data-testid="provider-guide-text"
          aria-live="polite"
          aria-atomic="true"
          className={cn('m-0 max-w-[80ch] [grid-area:1/1]', active ? 'text-ink' : 'text-ink-2')}
        >
          {active ? active.description : PROVIDER_GUIDE_DEFAULT}
        </p>
      </div>
      {/* Always the same box, so the text beside it keeps one width. */}
      <div className="size-11 shrink-0">
        {active && (
          <a
            href={active.website}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            className="flex size-11 items-center justify-center rounded-btn bg-soft text-on-soft"
          >
            <span className="material-symbols-outlined icon-20" aria-hidden="true">
              open_in_new
            </span>
          </a>
        )}
      </div>
    </div>
  );
}
