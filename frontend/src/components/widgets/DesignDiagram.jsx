/**
 * The diagram of an architecture design, with a walk-through.
 *
 * The numbers drawn in the picture are the steps of the page's "How it works"
 * list. Pressing one dims the picture except for the parts that step is about,
 * and shows the step's words underneath. On a phone the picture also moves in
 * on those parts, because a whole diagram is too small to read there.
 *
 * What lights up is worked out from the draw.io file when the diagram is made
 * and stored beside it (`src/data/designDiagrams`), so the built page and the
 * page in the browser agree and nothing is fetched or parsed here. See
 * docs/content/design-diagrams.md.
 *
 * Plain scrolling is left to the page: Ctrl or Cmd with the wheel zooms, and
 * dragging moves the picture only once it is enlarged.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { TransformComponent, TransformWrapper } from 'react-zoom-pan-pinch';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { frameParts } from '@/lib/designDiagram/frameParts';

// Below this width a step moves in on its parts.
const READABLE_WIDTH = 768;
const MAX_SCALE = 5;
// The colour of the numbered circles in the picture. The picture is white in
// the dark theme too, so what is drawn over it does not follow the theme.
const STEP_COLOUR = '#0B2A4A';

const lessMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** Everything but the step's own parts and lines, dimmed. */
function Spotlight({ width, height, step }) {
  const maskId = `lit-${useId().replace(/[^\w-]/g, '')}`;
  const lit = [...step.parts, ...step.lines];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="absolute inset-0 h-full w-full"
      aria-hidden="true"
      data-testid="diagram-spotlight"
    >
      <mask id={maskId}>
        <rect width={width} height={height} fill="#fff" />
        {lit.map(([x, y, w, h], i) => (
          <rect key={i} x={x} y={y} width={w} height={h} rx="8" fill="#000" />
        ))}
      </mask>
      <rect width={width} height={height} fill="#fff" fillOpacity="0.78" mask={`url(#${maskId})`} />
      {step.parts.map(([x, y, w, h], i) => (
        <rect
          key={i}
          x={x}
          y={y}
          width={w}
          height={h}
          rx="8"
          fill="none"
          stroke={STEP_COLOUR}
          strokeWidth="2.5"
        />
      ))}
    </svg>
  );
}

/**
 * The numbers in the picture, pressed with a mouse. The row below is the same
 * for everyone. Drawn in the picture's own units and not placed with a `style`:
 * the built pages list every distinct `style` in the site's security policy,
 * and one for each number of each design does not fit in it.
 */
function StepsInPicture({ diagram, active, onPick }) {
  return (
    <svg
      viewBox={`0 0 ${diagram.width} ${diagram.height}`}
      className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block"
      aria-hidden="true"
      data-testid="diagram-numbers"
    >
      {diagram.steps.map(({ at: [x, y] }, i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r="21"
          fill="transparent"
          strokeWidth="6"
          onClick={() => onPick(i)}
          className={`pointer-events-auto cursor-pointer ${
            active === i ? 'stroke-black/40' : 'stroke-transparent hover:stroke-black/20'
          }`}
        />
      ))}
    </svg>
  );
}

function ZoomButtons({ zoom }) {
  const buttons = [
    ['Zoom in', ZoomIn, () => zoom.current?.zoomIn()],
    ['Zoom out', ZoomOut, () => zoom.current?.zoomOut()],
    ['Show the whole diagram', RotateCcw, () => zoom.current?.resetTransform()],
  ];
  return (
    <div className="flex items-center gap-2">
      {buttons.map(([label, Icon, act]) => (
        <Button
          key={label}
          type="button"
          size="icon"
          variant="outline"
          className="size-11"
          aria-label={label}
          onClick={act}
        >
          <Icon className="size-5" aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

function StepRow({ steps, active, onPick }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Steps">
      {steps.map((_, i) => (
        <Button
          key={i}
          type="button"
          size="icon"
          variant="outline"
          aria-label={`Step ${i + 1}`}
          aria-pressed={active === i}
          onClick={() => onPick(i)}
          className={`size-11 ${active === i ? 'border-transparent bg-soft text-on-soft hover:bg-soft hover:text-on-soft' : ''}`}
        >
          {i + 1}
        </Button>
      ))}
      <Button
        type="button"
        variant="secondary"
        onClick={() => onPick(active === null ? 0 : active + 1)}
      >
        {active === null && 'Walk through it'}
        {active !== null && (active === steps.length - 1 ? 'Finish' : 'Next step')}
      </Button>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.diagram  one entry of `src/data/designDiagrams`
 * @param {string[]} props.steps  the page's "How it works" lines, in order
 * @param {string} props.title    the design's title
 * @param {string} [props.id]     where a link to the walk-through lands
 * @param {string} [props.walkKey] a new value starts the walk-through at step 1
 */
export default function DesignDiagram({ diagram, steps = [], title = '', id, walkKey = '' }) {
  const [active, setActive] = useState(null);
  const [enlarged, setEnlarged] = useState(false);
  const zoom = useRef(null);
  const frame = useRef(null);
  const step = active === null ? null : diagram.steps[active];

  // The step pressed again, or one past the last, ends the walk-through.
  const pick = (index) => {
    setActive(index === active || index >= diagram.steps.length ? null : index);
  };

  // A link elsewhere on the page starts it.
  const [walked, setWalked] = useState('');
  if (walkKey !== walked) {
    setWalked(walkKey);
    if (walkKey) setActive(0);
  }

  // On a phone the picture moves in on the step, and back out after the last.
  useEffect(() => {
    const { width = 0, height = 0 } = frame.current?.getBoundingClientRect() || {};
    if (!width || width >= READABLE_WIDTH) return;
    const boxes = active === null ? [] : diagram.steps[active].parts;
    const { x, y, scale } = frameParts(boxes, diagram, { width, height }, MAX_SCALE);
    zoom.current?.setTransform(x, y, scale, lessMotion() ? 0 : 300);
  }, [active, diagram]);

  return (
    <section
      id={id}
      aria-label={title ? `Diagram of ${title}` : 'Diagram'}
      data-testid="design-diagram"
      className="scroll-mt-24 space-y-4 rounded-xl border border-border bg-card p-4"
    >
      <figure className="space-y-3">
        <div ref={frame} className="overflow-hidden rounded-lg bg-white">
          <TransformWrapper
            ref={zoom}
            minScale={1}
            maxScale={MAX_SCALE}
            wheel={{ activationKeys: ['Control', 'Meta'] }}
            doubleClick={{ disabled: true }}
            panning={{ disabled: !enlarged, velocityDisabled: true }}
            onTransform={(_, { scale }) => setEnlarged(scale > 1.01)}
          >
            <TransformComponent
              wrapperStyle={{ width: '100%', overflow: 'hidden' }}
              contentStyle={{ width: '100%', transformOrigin: '0 0' }}
            >
              <div className="relative w-full" data-testid="diagram-picture">
                <img
                  src={diagram.picture}
                  alt={diagram.alt}
                  width={diagram.width}
                  height={diagram.height}
                  decoding="async"
                  className="block h-auto w-full select-none"
                />
                {step && <Spotlight width={diagram.width} height={diagram.height} step={step} />}
                <StepsInPicture diagram={diagram} active={active} onPick={pick} />
              </div>
            </TransformComponent>
          </TransformWrapper>
        </div>
        <figcaption className="text-ink-2">{diagram.caption}</figcaption>
      </figure>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <StepRow steps={diagram.steps} active={active} onPick={pick} />
        <ZoomButtons zoom={zoom} />
      </div>

      <div aria-live="polite" className="rounded-lg bg-low p-4" data-testid="diagram-step">
        {step ? (
          <p className="text-ink">
            <span className="font-semibold">
              Step {active + 1} of {diagram.steps.length}:
            </span>{' '}
            {steps[active]}
          </p>
        ) : (
          <p className="text-ink-2">
            Press a number to light up that step. Pinch, or hold Ctrl while you scroll, to zoom.
          </p>
        )}
      </div>
    </section>
  );
}
