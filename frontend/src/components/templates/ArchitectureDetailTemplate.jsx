import React, { useState } from 'react';
import { useParams, Link } from 'react-router';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentItem } from '@/lib/publicApi';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { architecturesByProvider } from '@/data/architectures';
import NotFoundPage from '@/pages/NotFoundPage';
import { useDesignDetails } from '@/hooks/useDesignDetails';
import { useLinkedPart } from '@/hooks/useLinkedPart';
import { useResolvedHotspots } from '@/hooks/useResolvedHotspots';
import ContextSidebar from '@/components/layout/ContextSidebar';
import { PROVIDER_DISPLAY_NAMES } from '@/components/shared/providerNames';
import ShareVia from '@/components/shared/ShareVia';
import MiniLandingFrame from '@/components/shared/MiniLandingFrame';
import DesignDiagram from '@/components/widgets/DesignDiagram';
import {
  architecturePromise,
  architectureSummary,
  deepDiveSections,
  drawnDiagram,
  hotspotsOf,
  landingBadges,
  landingPanes,
  paneDoors,
  resolveArchitecture,
  tabOfHash,
} from './architectureModel';
import { DeepDive } from './ArchitectureDeepDiveTabs';
import {
  ArchitectureHelmet,
  LandingActions,
  RelatedArchitectures,
} from './ArchitectureDetailParts';

// Which deep-dive tab is open. A link to a part of the page (`#cost`) opens the
// tab that part is in, and ScrollToTop then brings it into view. A tab pressed
// after that wins, until the next link. A tab that no longer exists falls back
// to the first.
function useDeepDiveTab(availableTabs, { hash, visit }) {
  const [pressed, setPressed] = useState({ visit: '', tab: '' });
  const wanted = pressed.visit === visit ? pressed.tab : tabOfHash(hash, availableTabs);
  const open = availableTabs.find(({ value }) => value === wanted) ?? availableTabs[0];
  return [open?.value ?? '', (tab) => setPressed({ visit, tab })];
}

// What the page shows of a design's drawn diagram: the walk-through, the
// picture for a link preview and the draw.io file. All unset when it has none.
function drawnFrame(drawn, steps, title, walkKey) {
  if (!drawn) return {};
  return {
    diagram: (
      <DesignDiagram
        id="how-it-works"
        diagram={drawn}
        steps={steps}
        title={title}
        walkKey={walkKey}
      />
    ),
    sharePicture: drawn.sharePicture,
    source: drawn.source,
  };
}

/**
 * Detail page template for architecture designs (#1084).
 *
 * Opens as a one-screen Mini Landing Page (Hero + Promise + Full-width Diagram
 * + 4 doorway panes: How it works, Key services, Security and best practices,
 * Outcome). Each pane links to its part of the page: How it works starts the
 * walk-through on the diagram, the others open their deep dive below.
 * Empty fields hide their pane or tab rather than rendering placeholder text.
 */
export default function ArchitectureDetailTemplate({ provider = 'aws' }) {
  const { slug } = useParams();
  const link = useLinkedPart();

  const { data: item, loading } = usePublicData(
    () => fetchPublicContentItem(slug),
    slug ? `architecture:${slug}` : ''
  );

  const providerKey = String(provider || 'aws').toLowerCase();
  // Only this provider's own catalogue. A provider with none (VMware today)
  // has no built-in designs, so a slug borrowed from another provider is an
  // unknown page, not that provider's design under this heading (#1616 item 3).
  const builtIn = architecturesByProvider[providerKey]?.[slug] || null;
  const { details, pending } = useDesignDetails(providerKey, slug);
  const staticData = builtIn && { ...builtIn, ...details };
  const architecture = resolveArchitecture(item, staticData, providerKey);

  // Before the early returns: hooks must run in the same order on every
  // render, and the loading branch below returns before the diagram exists.
  const resolvedHotspots = useResolvedHotspots(architecture?.diagramXml, hotspotsOf(architecture));

  const sections = deepDiveSections(architecture, { details, pending });
  const { availableTabs } = sections;
  const [activeTab, setActiveTab] = useDeepDiveTab(availableTabs, link);

  if (loading && !staticData && !architecture) {
    return (
      <div className="page-shell flex justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  // The site's own 404 page, the one every other unknown address shows, so the
  // page says "not found" the same way everywhere and the build's check for
  // `data-page="not-found"` recognises it.
  if (!architecture) {
    return <NotFoundPage />;
  }

  const panes = landingPanes(architecture, sections.specComponents, sections.specPatterns);
  const drawn = drawnFrame(
    drawnDiagram({ architecture, staticData, providerKey, slug, panes }),
    panes.howItWorks,
    architecture.title,
    link.hash === '#how-it-works' ? link.visit : ''
  );

  return (
    <div className="page-shell pt-4 md:pt-4">
      <ArchitectureHelmet
        architecture={architecture}
        sharePicture={drawn.sharePicture}
        canonicalUrl={`https://hybridcloudworks.com/${provider}/architecture-designs/${slug}`}
      />

      {/* Context Sidebar for Extras */}
      <ContextSidebar content={architecture.sidebarContent} />

      {/* Top Navigation & Share */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-4">
        <Button variant="ghost" asChild>
          <Link to={`/${provider}/architecture-designs`}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            All designs
          </Link>
        </Button>
        <ShareVia
          title={architecture.title || 'Architecture'}
          summary={architectureSummary(architecture)}
        />
      </div>

      {/* One-Screen Mini Landing Page (#1084) */}
      <MiniLandingFrame
        eyebrow={`${PROVIDER_DISPLAY_NAMES[providerKey] ?? provider} architecture design`}
        title={architecture.title}
        promise={architecturePromise(architecture)}
        badges={landingBadges(architecture)}
        tags={architecture.tags || []}
        diagram={drawn.diagram}
        diagramUrl={architecture.diagramUrl}
        hotspots={resolvedHotspots}
        topology={architecture.topology}
        howItWorks={panes.howItWorks}
        keyServices={panes.keyServices}
        practices={panes.practices}
        outcome={architecture.outcome}
        doors={paneDoors(sections, Boolean(drawn.diagram))}
        actions={
          <LandingActions
            architecture={architecture}
            diagramSource={drawn.source}
            hasImplementation={sections.hasImplementation}
          />
        }
      />

      {/* Only what the design has is offered here (#1084 item 3). */}
      {availableTabs.length > 0 && (
        <DeepDive
          architecture={architecture}
          sections={sections}
          pending={pending}
          activeTab={activeTab}
          onTab={setActiveTab}
        />
      )}

      {/* Related Architectures */}
      <RelatedArchitectures related={architecture.relatedArchitectures} />
    </div>
  );
}
