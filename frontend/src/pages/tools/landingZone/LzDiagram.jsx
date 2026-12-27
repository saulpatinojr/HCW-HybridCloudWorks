/**
 * The build as a picture (#668): the diagram card on the page. The SVG itself
 * is LzSvg.jsx, a pure function of the layout and the focused component, so
 * the pre-rendered SVG and the hydrated one agree byte for byte; this file
 * adds what only the page wants around it.
 *
 * Every box is a button that focuses its component in the teaches panel, so
 * the diagram is a second way to ask "what is this". Zoom and pan come from
 * react-zoom-pan-pinch, which the repository already ships
 * (components/widgets/InteractiveDiagram.jsx); plain scrolling is left to
 * the page and Ctrl or Cmd with the wheel zooms, so the diagram does not
 * swallow the scroll on its way past. Colours are Tailwind `fill-*` and
 * `stroke-*` classes with dark variants, from styles.js, never inline.
 */
import React from 'react';
import { TransformComponent, TransformWrapper } from 'react-zoom-pan-pinch';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { layoutDiagram } from '@/lib/landingZone';
import { LzSvg } from './LzSvg';
import { HINT_CLASS, KINDS, KIND_LABEL, SWATCH_CLASS } from './styles';

// The SVG and its helpers moved to LzSvg.jsx when the article embed (#670)
// needed them without the zoom wrapper; the names stay importable from here.
export { LzSvg, componentForNode, describeLayout } from './LzSvg';

function Legend({ layout }) {
  const present = new Set(layout.nodes.map((n) => n.kind));
  const hasPeering = layout.edges.some((e) => e.kind === 'peering');
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2" aria-label="Legend">
      {KINDS.filter((kind) => present.has(kind)).map((kind) => (
        <li key={kind} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block h-3 w-4 rounded-sm border ${SWATCH_CLASS[kind]}`}
          />
          {KIND_LABEL[kind]}
        </li>
      ))}
      {hasPeering ? (
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block w-4 border-t-2 border-link" />
          Joined to the hub
        </li>
      ) : null}
    </ul>
  );
}

/**
 * @param {object} props
 * @param {object} props.state  the normalised build
 * @param {string} props.focusedId  the component the teaches panel shows
 * @param {(id: string) => void} props.onFocus
 * @param {React.ReactNode} [props.facts]  the build in figures, beside the heading
 */
export function LzDiagram({ state, focusedId, onFocus, facts = null }) {
  const layout = layoutDiagram(state);
  const empty = layout.nodes.length === 0;

  return (
    <section
      aria-labelledby="lz-plan-heading"
      className="flex flex-col gap-4 rounded-xl bg-mid p-4 sm:p-6"
      data-testid="lz-diagram-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <h2 id="lz-plan-heading" className="type-card-title text-ink">
          The plan
        </h2>
        {facts}
      </div>
      {empty ? (
        <p className="text-ink-2" data-testid="lz-diagram-empty">
          Nothing to draw yet. Tick Management groups in the build panel to start the tree; every
          other component hangs from it.
        </p>
      ) : (
        <TransformWrapper
          minScale={0.5}
          maxScale={4}
          wheel={{ activationKeys: ['Control', 'Meta'] }}
          doubleClick={{ disabled: true }}
          panning={{ velocityDisabled: true }}
        >
          {({ zoomIn, zoomOut, resetTransform }) => (
            <>
              <div className="overflow-hidden rounded-lg">
                <TransformComponent
                  wrapperStyle={{ width: '100%' }}
                  contentStyle={{ width: '100%' }}
                >
                  <LzSvg layout={layout} focusedId={focusedId} onFocus={onFocus} />
                </TransformComponent>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-11"
                  aria-label="Zoom in"
                  onClick={() => zoomIn()}
                >
                  <ZoomIn className="size-5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-11"
                  aria-label="Zoom out"
                  onClick={() => zoomOut()}
                >
                  <ZoomOut className="size-5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-11"
                  aria-label="Reset view"
                  onClick={() => resetTransform()}
                >
                  <RotateCcw className="size-5" aria-hidden="true" />
                </Button>
              </div>
            </>
          )}
        </TransformWrapper>
      )}
      {empty ? null : (
        <>
          <Legend layout={layout} />
          <p className={HINT_CLASS}>
            Click a box to read about its part. Drag to pan, and hold Ctrl while you scroll, or
            pinch, to zoom.
          </p>
        </>
      )}
    </section>
  );
}
