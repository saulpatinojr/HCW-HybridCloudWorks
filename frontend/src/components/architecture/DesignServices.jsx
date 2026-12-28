/**
 * Each service of a design: what it does there, how it is set, and which
 * steps of "How it works" it takes part in. The Key services pane at the top
 * of the page opens this, and `#service-<id>` goes to one of them.
 */
import React from 'react';
import { ExternalLink } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

function StepNumbers({ steps }) {
  if (steps.length === 0) return null;
  const word = steps.length === 1 ? 'Step' : 'Steps';
  return (
    <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-ink-2">
      <span>{word} in the diagram:</span>
      {steps.map((step) => (
        <span
          key={step}
          className="inline-flex size-6 items-center justify-center rounded-full bg-soft font-semibold text-on-soft"
        >
          {step}
        </span>
      ))}
    </p>
  );
}

function ServiceCard({ service }) {
  const { id, name, icon, summary, settings = [], steps = [], docs } = service;
  return (
    <Card id={`service-${id}`} className="scroll-mt-40 bg-card" data-testid="design-service">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3">
          {/* The icons are drawn for white, so they keep it in the dark theme. */}
          {icon && (
            <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-white p-2">
              <img src={icon} alt="" width="32" height="32" loading="lazy" className="size-8" />
            </span>
          )}
          <CardTitle className="text-lg">{name}</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="m-0 text-ink">{summary}</p>
        <StepNumbers steps={steps} />
        <ul className="m-0 list-disc space-y-2 pl-6 text-ink-2">
          {settings.map((setting) => (
            <li key={setting}>{setting}</li>
          ))}
        </ul>
        {docs && (
          <a
            href={docs.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-link underline-offset-2 hover:underline"
          >
            {docs.label}
            <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
          </a>
        )}
      </CardContent>
    </Card>
  );
}

export default function DesignServices({ services }) {
  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      {services.map((service) => (
        <ServiceCard key={service.id} service={service} />
      ))}
    </div>
  );
}
