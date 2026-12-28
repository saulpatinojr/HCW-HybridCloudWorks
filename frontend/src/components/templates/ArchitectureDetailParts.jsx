import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { Download, ExternalLink, Code, FlaskConical, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { architectureSummary } from './architectureModel';

// The head tags, landing-pane buttons and related list of
// ArchitectureDetailTemplate.

export function ArchitectureHelmet({ architecture, canonicalUrl, sharePicture = '' }) {
  const summary = architectureSummary(architecture);
  // A link preview needs a whole address, and no preview draws an SVG.
  const picture = sharePicture ? new URL(sharePicture, canonicalUrl).href : architecture.diagramUrl;
  return (
    <Helmet>
      <title>{`${architecture.title} | HCW`}</title>
      <meta name="description" content={summary} />
      <link rel="canonical" href={canonicalUrl} />
      {/* Open Graph */}
      <meta property="og:type" content="article" />
      <meta property="og:title" content={`${architecture.title} | HCW`} />
      <meta property="og:description" content={summary} />
      <meta property="og:url" content={canonicalUrl} />
      {picture && <meta property="og:image" content={picture} />}
      {/* Twitter Card */}
      <meta name="twitter:card" content={picture ? 'summary_large_image' : 'summary'} />
      <meta name="twitter:title" content={`${architecture.title} | HCW`} />
      <meta name="twitter:description" content={summary} />
      {picture && <meta name="twitter:image" content={picture} />}
    </Helmet>
  );
}

// One outline button that links inside the site.
function LinkButton({ to, Icon, label }) {
  return (
    <Button variant="outline" asChild>
      <Link to={to}>
        <Icon className="h-4 w-4 mr-2" />
        {label}
      </Link>
    </Button>
  );
}

export function LandingActions({
  architecture,
  diagramSource = '',
  hasImplementation,
  onViewCode,
}) {
  return (
    <>
      {diagramSource && (
        <Button asChild>
          <a href={diagramSource} download>
            <Download className="h-4 w-4 mr-2" />
            Download the draw.io file
          </a>
        </Button>
      )}
      {architecture.diagramUrl && (
        <Button asChild>
          <a href={architecture.diagramUrl} download>
            <Download className="h-4 w-4 mr-2" />
            Download Diagram
          </a>
        </Button>
      )}
      {hasImplementation && (
        <Button variant="outline" onClick={onViewCode}>
          <Code className="h-4 w-4 mr-2" />
          View IaC Code
        </Button>
      )}
      {architecture.landingZonePreset && (
        <LinkButton
          to={`/tools/landing-zone?preset=${architecture.landingZonePreset}`}
          Icon={Layers}
          label="Landing Zone Builder"
        />
      )}
      {architecture.interactiveLabId && (
        <LinkButton
          to={`/education/labs/${architecture.interactiveLabId}`}
          Icon={FlaskConical}
          label="Test in Browser Lab"
        />
      )}
      {architecture.demoUrl && (
        <Button variant="outline" asChild>
          <a href={architecture.demoUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4 mr-2" />
            Live Demo
          </a>
        </Button>
      )}
    </>
  );
}

export function RelatedArchitectures({ related }) {
  if (!related || related.length === 0) return null;
  return (
    <section>
      <h2 className="type-section-title mb-6 text-ink">Related Architectures</h2>
      <div className="grid md:grid-cols-3 gap-4">
        {related.map((entry, i) => (
          <Card key={i} className="bg-card ">
            <CardContent className="p-6">
              <h3 className="font-semibold mb-2">{entry.title}</h3>
              <p className="text-ink-2 line-clamp-2">{entry.description}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
