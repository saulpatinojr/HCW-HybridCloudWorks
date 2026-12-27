import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Maximize2, Minimize2, Search, Expand, Orbit } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { graphModel, visibleGraph, NODE_TYPES, EDGE_TYPES } from './graphModel';
import { subjectsOf } from './subjects';
import GraphCanvas from './GraphCanvas';
import { fillWith } from './GraphParts';
import MapAppearance from './MapAppearance';
import MapDetails from './MapDetails';
import MapNavigator from './MapNavigator';
import { MapFilters, MapLegend } from './MapOverlays';
import { useMapEngine } from './useMapEngine';
import {
  PALETTES,
  COLOUR_MODES,
  loadAppearance,
  saveAppearance,
  paletteFor,
} from './mapPreferences';
import { recencyRange } from './recencyScale';
import { useDarkTheme } from './useDarkTheme';

const ALL_KINDS = Object.keys(EDGE_TYPES);
const MODE_LABELS = { subject: 'Subject', type: 'Type', recency: 'Recency' };

/** What is drawn and how: the filters, the appearance and what follows from them. */
function useMapView(nodes, edges, type) {
  const [chosenId, setFocusId] = useState(null);
  const [query, setQuery] = useState('');
  const [kinds, setKinds] = useState(ALL_KINDS);
  const [localOnly, setLocalOnly] = useState(false);
  const [hideIsolated, setHideIsolated] = useState(false);
  const [labels, setLabels] = useState(true);
  const [appearance, setAppearance] = useState(loadAppearance);
  // No scheme chosen: Night in the dark theme, Cloud in the light one (#1987).
  const palette = paletteFor(appearance, useDarkTheme());
  const theme = PALETTES[palette];
  const colors = useMemo(
    () => ({ ...theme.nodes, ...appearance.colors }),
    [theme, appearance.colors]
  );
  // Everything loaded decides where nodes sit; the filters only what is shown.
  const whole = useMemo(() => graphModel(nodes, edges, ALL_KINDS), [nodes, edges]);
  const shown = useMemo(() => nodes.filter((n) => !type || n.type === type), [nodes, type]);
  const model = useMemo(() => graphModel(shown, edges, kinds), [shown, edges, kinds]);
  // An item the type filter hides cannot stay selected: nothing could clear it.
  const focusId = model.byId.has(chosenId) ? chosenId : null;
  const subjects = useMemo(() => subjectsOf(nodes), [nodes]);
  const range = useMemo(() => recencyRange(nodes), [nodes]);
  const { colourBy } = appearance;
  const fillFor = useMemo(
    () => fillWith({ theme, colors, colourBy, range, subjects }),
    [theme, colors, colourBy, range, subjects]
  );
  const neighborhoodId = localOnly ? focusId : null;
  const graph = useMemo(
    () => visibleGraph(model, { query, focusId: neighborhoodId, localOnly, hideIsolated }),
    [model, query, neighborhoodId, localOnly, hideIsolated]
  );
  const counts = useMemo(() => {
    const { links } = graphModel(shown, edges, ALL_KINDS);
    return Object.fromEntries(
      ALL_KINDS.map((kind) => [kind, links.filter((e) => e.kind === kind).length])
    );
  }, [shown, edges]);
  const types = useMemo(
    () => Object.keys(NODE_TYPES).filter((kind) => shown.some((node) => node.type === kind)),
    [shown]
  );
  return {
    focusId,
    setFocusId,
    query,
    setQuery,
    kinds,
    setKinds,
    labels,
    appearance,
    changeAppearance: (next) => {
      setAppearance(next);
      saveAppearance(next);
    },
    palette,
    theme,
    colors,
    whole,
    model,
    subjects,
    range,
    fillFor,
    graph,
    counts,
    types,
    switches: [
      ['Labels', labels, setLabels],
      ['Hide unconnected', hideIsolated, setHideIsolated],
      ['Selected neighborhood', localOnly, setLocalOnly],
    ],
  };
}

function MapToolbar({ view, onTidy, fullscreen, expanded, onExpand, onFullScreen, buttonRef }) {
  const { appearance, changeAppearance } = view;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b p-3">
      <label className="relative min-w-48 flex-1">
        <Search
          className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
          aria-hidden
        />
        <span className="sr-only">Find in map</span>
        <input
          className="h-9 w-full rounded-md border border-input bg-background pl-10 pr-3 text-sm"
          value={view.query}
          onChange={(e) => view.setQuery(e.target.value)}
          placeholder="Find an idea, title, or tag…"
        />
      </label>
      <div
        role="group"
        aria-label="Colour nodes by"
        className="flex h-9 overflow-hidden rounded-md border"
      >
        {COLOUR_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={appearance.colourBy === mode}
            onClick={() => changeAppearance({ ...appearance, colourBy: mode })}
            className="border-r px-3 text-sm last:border-r-0 hover:bg-muted/60 aria-pressed:bg-muted aria-pressed:font-semibold"
          >
            {MODE_LABELS[mode]}
          </button>
        ))}
      </div>
      <MapAppearance value={appearance} palette={view.palette} onChange={changeAppearance} />
      <Button variant="outline" size="sm" className="h-9" onClick={onTidy}>
        <Orbit className="mr-2 h-4 w-4" aria-hidden="true" />
        Tidy layout
      </Button>
      {!fullscreen && (
        <Button
          variant="outline"
          size="icon"
          className="h-9 w-9"
          aria-label={expanded ? 'Compact canvas' : 'Expand canvas'}
          title={expanded ? 'Compact canvas' : 'Expand canvas'}
          onClick={onExpand}
        >
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>
      )}
      {!fullscreen && (
        <Button ref={buttonRef} variant="outline" size="sm" className="h-9" onClick={onFullScreen}>
          <Expand className="mr-2 h-4 w-4" aria-hidden="true" />
          Full screen
        </Button>
      )}
    </div>
  );
}

function canvasHeight(fullscreen, expanded) {
  if (fullscreen) return 'h-[60dvh] xl:h-auto xl:min-h-0 xl:flex-1';
  return expanded ? 'h-[920px] xl:h-[1280px]' : 'h-[460px] xl:h-[640px]';
}

/** The two panels beside the map; under it on a narrow screen. */
function MapPanels({ view, onPick, onSelect }) {
  const { focusId, setFocusId, fillFor, model, graph } = view;
  return (
    <aside className="border-t xl:relative xl:border-l xl:border-t-0" aria-label="Map details">
      <div className="flex flex-col xl:absolute xl:inset-0">
        <div className="p-4 xl:min-h-0 xl:flex-[1.15] xl:overflow-y-auto">
          <MapDetails
            model={model}
            subjects={view.subjects}
            theme={view.theme}
            focusId={focusId}
            onFocus={(id) => (id ? onPick(id) : setFocusId(null))}
            onSelect={onSelect}
            onSubject={view.setQuery}
            fillFor={fillFor}
          />
        </div>
        <div className="max-h-96 overflow-y-auto border-t xl:max-h-none xl:min-h-0 xl:flex-1">
          <MapNavigator
            nodes={graph.nodes}
            neighbors={model.neighbors}
            focusId={focusId}
            onPick={onPick}
            onOpen={onSelect}
            fillFor={fillFor}
          />
        </div>
      </div>
    </aside>
  );
}

export default function BrainMap({ nodes, edges, type = '', onSelect }) {
  const [expanded, setExpanded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const fullScreenButton = useRef(null);
  const canvas = useRef(null);
  const view = useMapView(nodes, edges, type);
  const { theme, setFocusId } = view;
  const reducedMotion = Boolean(useReducedMotion());
  const { layout, engine, settled } = useMapEngine(view.whole, view.subjects, !reducedMotion);
  // Chosen in a panel, not on the map: also bring it into view.
  const pick = useCallback(
    (id) => {
      setFocusId(id);
      canvas.current?.show(id);
    },
    [setFocusId]
  );
  const workspace = (
    <div
      className={`rounded-lg border bg-card ${fullscreen ? 'flex min-h-0 flex-1 flex-col overflow-y-auto' : ''}`}
    >
      <MapToolbar
        view={view}
        onTidy={engine.tidy}
        fullscreen={fullscreen}
        expanded={expanded}
        onExpand={() => setExpanded((v) => !v)}
        onFullScreen={() => setFullscreen(true)}
        buttonRef={fullScreenButton}
      />
      <div
        className={`grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] ${fullscreen ? 'xl:min-h-0 xl:flex-1' : ''}`}
      >
        <div
          data-testid="map-canvas"
          data-palette={view.palette}
          className="relative flex min-h-0 min-w-0 flex-col overflow-hidden xl:rounded-bl-lg"
          style={{
            backgroundColor: theme.background,
            backgroundImage: `radial-gradient(${theme.border} 1px, transparent 1px)`,
            backgroundSize: '22px 22px',
          }}
        >
          <MapFilters
            kinds={view.kinds}
            onKinds={view.setKinds}
            counts={view.counts}
            switches={view.switches}
            theme={theme}
          />
          <GraphCanvas
            ref={canvas}
            graph={view.graph}
            model={view.model}
            layout={layout}
            engine={engine}
            settled={settled}
            subjects={view.subjects}
            focusId={view.focusId}
            onFocus={setFocusId}
            labels={view.labels}
            appearance={view.appearance}
            theme={theme}
            fillFor={view.fillFor}
            wheelZooms={fullscreen}
            animate={!reducedMotion}
            className={canvasHeight(fullscreen, expanded)}
          />
          <MapLegend
            colourBy={view.appearance.colourBy}
            colors={view.colors}
            range={view.range}
            types={view.types}
            graph={view.graph}
            theme={theme}
          />
        </div>
        <MapPanels
          view={view}
          onPick={pick}
          onSelect={(id) => {
            setFullscreen(false);
            onSelect(id);
          }}
        />
      </div>
    </div>
  );
  return (
    <Dialog open={fullscreen} onOpenChange={setFullscreen}>
      {!fullscreen && workspace}
      <DialogContent
        className="left-3 top-3 flex h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-none translate-x-0 translate-y-0 flex-col gap-3 overflow-hidden p-4 sm:rounded-xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          fullScreenButton.current?.focus();
        }}
      >
        <DialogTitle>Knowledge map</DialogTitle>
        <DialogDescription className="sr-only">
          Explore your notes and connections. Close with the X button or Escape to return to the
          page.
        </DialogDescription>
        {fullscreen && workspace}
      </DialogContent>
    </Dialog>
  );
}
