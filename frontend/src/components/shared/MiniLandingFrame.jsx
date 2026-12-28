/* eslint-disable complexity */
/**
 * Shared Mini Landing Page framing (#1084) for Architecture Designs and Labs.
 *
 * Every design (`/<provider>/architecture-designs/<slug>`) and framed lab
 * (#1080, #1082, #1083) opens as a one-screen landing view:
 *   1. Hero: the title and a one-line `promise`.
 *   2. Full-width diagram: interactive image with hotspots or structured SVG/node diagram.
 *   3. Up to four doorway panes under the diagram:
 *      - How it works (`howItWorks`: ordered steps)
 *      - Key services (`keyServices`: `{ name, icon, role }[]`)
 *      - Security and best practices (`practices`: checklist lines)
 *      - Outcome (`outcome`: string or lines)
 *
 * Each pane is a door that opens its deep dive: with `doors`, links to the parts
 * of the page it leads to; without, `onOpenDeepDive(paneId)` or an anchor
 * `#<targetId>`. Any pane whose field is empty is left out, and nothing shows
 * placeholder text.
 */
import React from 'react';
import { Link } from 'react-router';
import { CheckCircle2, ArrowRight, Layers, ShieldCheck, Sparkles, GitCommit } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import InteractiveDiagram from '@/components/widgets/InteractiveDiagram';
import { firstField } from './firstField';

/** Normalize a string or array of strings into non-empty trimmed lines. */
export function normalizeLines(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((line) => String(line || '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Normalize `keyServices` entries (`{ name, icon, role }`) and drop incomplete
 * rows. `picture`, when there is one, is the vendor's own icon and is shown in
 * place of the symbol.
 */
export function normalizeKeyServices(services) {
  if (!Array.isArray(services)) return [];
  return services
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => ({
      name: String(entry.name || '').trim(),
      icon: String(entry.icon || 'layers').trim(),
      role: String(entry.role || '').trim(),
      picture: String(entry.picture || '').trim(),
    }))
    .filter((entry) => entry.name && entry.role);
}

/**
 * Built-in SVG topology diagram for designs that provide `topology` metadata
 * (such as the reference Secure 2-Tier Application on Azure) when an external
 * raster `diagramUrl` is not supplied.
 */
export function TopologyDiagram({ topology, hotspots = [], onHotspotClick }) {
  const [selected, setSelected] = React.useState(null);
  if (!topology || !Array.isArray(topology.stages) || topology.stages.length === 0) {
    return null;
  }

  const activeDetail = selected || topology.stages[0] || hotspots[0] || null;
  const detailText = activeDetail
    ? firstField(activeDetail, ['description', 'subtitle', 'guardrail'], undefined)
    : undefined;
  const handleSelect = (entry, idx) => {
    setSelected(entry);
    onHotspotClick?.(entry, idx);
  };

  return (
    <div className="w-full rounded-xl bg-low p-4 sm:p-6" data-testid="topology-diagram">
      {topology.caption && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-ink">{topology.caption}</span>
          {Array.isArray(topology.surrounding) && topology.surrounding.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" data-testid="topology-surrounding">
              {topology.surrounding.map((item) => (
                <span
                  key={item}
                  className="rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft"
                >
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
        {topology.stages.map((stage, idx) => (
          <button
            key={stage.id || stage.title || idx}
            type="button"
            onClick={() => handleSelect(stage, idx)}
            className="flex flex-col justify-between rounded-lg border border-border bg-card p-4 text-left transition-colors hover:border-tone"
            data-testid="topology-stage"
          >
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-soft text-sm font-semibold text-on-soft">
                  {idx + 1}
                </span>
                {stage.boundary && <span className="text-sm text-ink-2">{stage.boundary}</span>}
              </div>
              <p className="font-semibold text-ink">{stage.title}</p>
              {stage.subtitle && <p className="mt-1 text-sm text-ink-2">{stage.subtitle}</p>}
              {stage.description && <p className="mt-2 text-sm text-ink-2">{stage.description}</p>}
            </div>
            {stage.guardrail && <p className="mt-3 text-sm text-ok">{stage.guardrail}</p>}
          </button>
        ))}
      </div>

      {hotspots.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {hotspots.map((spot, index) => (
            <button
              key={spot.id || spot.label || index}
              type="button"
              onClick={() => handleSelect(spot, index)}
              className="inline-flex min-h-11 items-center gap-2 rounded-btn border border-border bg-card px-4 text-ink hover:bg-mid"
            >
              <span className="font-semibold text-link">{index + 1}</span>
              <span>{spot.label}</span>
            </button>
          ))}
        </div>
      )}

      {detailText && (
        <div className="mt-4 rounded-lg bg-card p-4 text-ink-2" data-testid="topology-detail">
          <span className="font-semibold text-ink">
            {activeDetail.title || activeDetail.label}:{' '}
          </span>
          <span>{detailText}</span>
        </div>
      )}
    </div>
  );
}

// The icons of the vendors are drawn for white, so they keep it in the dark theme.
function ServiceMark({ service }) {
  if (service.picture) {
    return (
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-sm bg-white p-0.5">
        <img src={service.picture} alt="" width="20" height="20" className="size-5" />
      </span>
    );
  }
  return (
    <span
      className="material-symbols-outlined icon-20 mt-0.5 shrink-0 text-link"
      aria-hidden="true"
    >
      {service.icon}
    </span>
  );
}

/**
 * The doorway panes that have something to show, in their fixed order: How
 * it works, Key services, Security and best practices, Outcome.
 */
function buildPanes({ steps, services, checklist, outcomeLines, deepDiveLabels }) {
  return [
    steps.length > 0 && {
      id: 'how-it-works',
      title: 'How it works',
      icon: GitCommit,
      cta: deepDiveLabels['how-it-works'] || 'Walk the flow',
      target: '#deep-dive-how-it-works',
      body: (
        <ol className="list-decimal space-y-2 pl-6 text-ink-2">
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      ),
    },
    services.length > 0 && {
      id: 'key-services',
      title: 'Key services',
      icon: Layers,
      cta: deepDiveLabels['key-services'] || 'Inspect services',
      target: '#deep-dive-key-services',
      body: (
        <ul className="space-y-2">
          {services.map((svc) => (
            <li key={svc.name} className="flex items-start gap-2">
              <ServiceMark service={svc} />
              <div>
                <span className="font-semibold text-ink">{svc.name}:</span>{' '}
                <span className="text-ink-2">{svc.role}</span>
              </div>
            </li>
          ))}
        </ul>
      ),
    },
    checklist.length > 0 && {
      id: 'security',
      title: 'Security and best practices',
      icon: ShieldCheck,
      cta: deepDiveLabels.security || 'Open security deep dive',
      target: '#deep-dive-security',
      body: (
        <ul className="space-y-2 text-ink-2">
          {checklist.map((item, i) => (
            <li key={i} className="flex items-start gap-2">
              <CheckCircle2 className="mt-1 size-4 shrink-0 text-ok" aria-hidden="true" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{item}</span>
            </li>
          ))}
        </ul>
      ),
    },
    outcomeLines.length > 0 && {
      id: 'outcome',
      title: 'Outcome',
      icon: Sparkles,
      cta: deepDiveLabels.outcome || 'Open implementation & cost',
      target: '#deep-dive-outcome',
      body: (
        <div className="space-y-2 text-ink-2">
          {outcomeLines.slice(0, 2).map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      ),
    },
  ].filter(Boolean);
}

// The xl column class for 1-4 panes: four or three across, else two.
function paneGridClass(count) {
  return { 4: 'xl:grid-cols-4', 3: 'xl:grid-cols-3' }[Math.min(count, 4)] || 'xl:grid-cols-2';
}

// On a wide screen the buttons stand beside the title, so that the diagram
// starts higher up the first screen.
function MiniLandingHero({ HeadingTag, title, promise, eyebrow, badges, tags, actions }) {
  return (
    <header className="space-y-3" data-testid="mini-landing-hero">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-8">
        <div className="min-w-0 space-y-3">
          {title && <HeadingTag className="type-page-title text-ink">{title}</HeadingTag>}

          {promise && (
            <p className="type-lead text-ink-2" data-testid="mini-landing-promise">
              {promise}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap gap-3 lg:max-w-md lg:shrink-0 lg:justify-end">
            {actions}
          </div>
        )}
      </div>

      {(eyebrow || badges.length > 0 || tags.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {eyebrow && <span className="font-semibold text-link">{eyebrow}</span>}
          {badges.map((badge) => (
            <Badge key={badge.label} variant={badge.variant || 'default'}>
              {badge.label}
            </Badge>
          ))}
          {tags.map((tag, i) => (
            <Badge key={`${tag}-${i}`} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>
      )}
    </header>
  );
}

function MiniLandingDiagram({ diagram, diagramUrl, topology, hotspots, onHotspotClick }) {
  let content = diagram;
  if (!content && diagramUrl) {
    content = (
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <InteractiveDiagram
          imageUrl={diagramUrl}
          hotspots={hotspots}
          onHotspotClick={onHotspotClick || (() => {})}
        />
      </div>
    );
  } else if (!content) {
    content = (
      <TopologyDiagram topology={topology} hotspots={hotspots} onHotspotClick={onHotspotClick} />
    );
  }
  return (
    <div className="w-full" data-testid="mini-landing-diagram">
      {content}
    </div>
  );
}

const DOOR = 'inline-flex min-h-11 items-center gap-2 font-semibold text-link hover:underline';

// One door for each part of the page the pane leads to. They are ordinary
// links, so they can be copied, opened in a new tab and gone back from.
function DoorLinks({ paneId, doors }) {
  return doors.map(({ to, label }, i) => (
    <Link
      key={to}
      to={to}
      data-testid={`landing-pane-door-${paneId}${i > 0 ? `-${i + 1}` : ''}`}
      className={DOOR}
    >
      <span>{label}</span>
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  ));
}

function DoorButton({ pane, onOpen }) {
  return (
    <a
      href={pane.target}
      onClick={(event) => {
        if (onOpen) {
          event.preventDefault();
          onOpen(pane.id);
        }
      }}
      data-testid={`landing-pane-door-${pane.id}`}
      className={DOOR}
    >
      <span>{pane.cta}</span>
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </a>
  );
}

function DoorwayPane({ pane, isSelected, onOpen, doors }) {
  const Icon = pane.icon;
  return (
    <div
      data-testid={`landing-pane-${pane.id}`}
      className={`flex flex-col justify-between rounded-xl border p-4 ${
        isSelected ? 'border-transparent bg-soft' : 'border-border bg-card'
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Icon className="size-5 shrink-0 text-link" aria-hidden="true" />
          <h2 className="type-card-title text-ink">{pane.title}</h2>
        </div>
        {pane.body}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-6">
        {doors ? (
          <DoorLinks paneId={pane.id} doors={doors[pane.id] ?? []} />
        ) : (
          <DoorButton pane={pane} onOpen={onOpen} />
        )}
      </div>
    </div>
  );
}

export default function MiniLandingFrame({
  title,
  promise,
  eyebrow,
  badges = [],
  tags = [],
  actions = null,
  diagram = null,
  diagramUrl = '',
  topology = null,
  hotspots = [],
  onHotspotClick,
  howItWorks = [],
  keyServices = [],
  practices = [],
  outcome = '',
  activePane = null,
  onOpenDeepDive,
  onSelectPane,
  deepDiveLabels = {},
  doors = null,
  headingLevel = 'h1',
}) {
  const HeadingTag = headingLevel === 'h2' ? 'h2' : 'h1';
  const handleOpenDeepDive = onOpenDeepDive || onSelectPane;
  const steps = normalizeLines(howItWorks);
  const services = normalizeKeyServices(keyServices);
  const checklist = normalizeLines(practices);
  const outcomeLines = normalizeLines(outcome);

  const panes = buildPanes({ steps, services, checklist, outcomeLines, deepDiveLabels });

  const hasDiagram = Boolean(diagram || diagramUrl || topology);

  return (
    <section className="space-y-4" data-testid="mini-landing-frame">
      {/* Hero */}
      <MiniLandingHero
        HeadingTag={HeadingTag}
        title={title}
        promise={promise}
        eyebrow={eyebrow}
        badges={badges}
        tags={tags}
        actions={actions}
      />

      {/* Full-width Diagram */}
      {hasDiagram && (
        <MiniLandingDiagram
          diagram={diagram}
          diagramUrl={diagramUrl}
          topology={topology}
          hotspots={hotspots}
          onHotspotClick={onHotspotClick}
        />
      )}

      {/* Four Doorway Panes (only non-empty panes render) */}
      {panes.length > 0 && (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 ${paneGridClass(panes.length)} gap-4`}
          data-testid="mini-landing-panes"
        >
          {panes.map((pane) => (
            <DoorwayPane
              key={pane.id}
              pane={pane}
              isSelected={activePane === pane.id}
              onOpen={handleOpenDeepDive}
              doors={doors}
            />
          ))}
        </div>
      )}
    </section>
  );
}
