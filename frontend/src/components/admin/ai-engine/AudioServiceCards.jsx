/**
 * The two audio services beside the chat providers on AI Services: ElevenLabs
 * reads aloud and Plaud turns recordings into text (ADR 0055).
 *
 * They are not providers a call falls through to, so a card has no switch, no
 * model list and no place in the Priority list. What it says and its Test
 * come from the Integrations registry, so this page and Integrations cannot
 * disagree, and a test run here is recorded in the same place.
 */
import React, { useEffect } from 'react';
import { BookOpen, Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import IntegrationBadge from '@/components/admin/shared/IntegrationBadge';
import SharedStatusBadge from '@/components/admin/shared/StatusBadge';
import {
  COST_LEDGER_HREF,
  PersistedStatusLine,
  TestResultLine,
  cardStatus,
} from '@/components/admin/integrations/ServiceCard';
import ServiceMark from '@/components/admin/integrations/ServiceMark';
import { SERVICES } from '@/components/admin/integrations/serviceRegistry';
import useServiceTests from '@/components/admin/integrations/useServiceTests';
import { serviceCardHref } from '@/lib/itemLinks';
import { organisationAccent } from '@/lib/organisationLogos';

const KEYS_HREF = '/admin/integrations?tab=keys';
const LINK_CLASS = 'underline underline-offset-2';

/** Where each one is set up: the places its key, voices or sign-in live. */
const SETUP = {
  elevenlabs: [
    { label: 'Its key', to: KEYS_HREF, text: 'Integrations → Keys' },
    { label: 'Its voices', to: '/admin/platform-settings?tab=audio', text: 'Settings → Audio' },
  ],
  plaud: [
    { label: 'Its keys', to: KEYS_HREF, text: 'Integrations → Keys' },
    {
      label: 'Its sign-in',
      to: '/admin/recording-hub?tab=settings',
      text: 'Recording Hub → Settings',
    },
  ],
};

export const AUDIO_SERVICES = Object.keys(SETUP).map((id) =>
  SERVICES.find((service) => service.id === id)
);

function Fact({ term, children }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 wrap-break-word">{children}</dd>
    </>
  );
}

export function AudioServiceCard({ service, result, record, testing, onTest }) {
  const accent = organisationAccent(service.id, 'org-card');
  const status = cardStatus(result, record);
  return (
    <Card className={accent.className} style={accent.style} data-service={service.id}>
      <CardContent className="pt-4">
        <div className="flex items-start gap-3">
          <ServiceMark service={service} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">{service.name}</h3>
              <IntegrationBadge id={service.id} size="xs" />
              {status ? <SharedStatusBadge status={status} size="xs" /> : null}
            </div>
            <p className="mb-0 mt-0.5 text-xs text-muted-foreground">{service.description}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              onClick={onTest}
              disabled={testing}
              aria-label={testing ? `Testing ${service.name}` : `Test ${service.name}`}
            >
              {testing ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="mr-1 h-3 w-3" aria-hidden="true" />
              )}
              Test
            </Button>
            <AdminLink
              to={`/admin/ai-engine/docs/${service.id}`}
              className="inline-flex h-7 w-7 items-center justify-center text-muted-foreground hover:text-foreground"
              aria-label={`View docs for ${service.name}`}
              title="View setup instructions"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            </AdminLink>
          </div>
        </div>

        <div aria-live="polite">
          <TestResultLine result={result} />
        </div>
        <PersistedStatusLine
          record={record}
          repeatsError={Boolean(result && !result.ok && result.message === record?.lastError)}
        />

        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <Fact term="Does here">{service.capabilities.join(' · ')}</Fact>
          <Fact term="Used in">{service.usedIn.join(', ')}</Fact>
          <Fact term="Cost">
            {service.cost} The plan and its price are kept on{' '}
            <AdminLink to={COST_LEDGER_HREF} className={LINK_CLASS}>
              Cost → Services
            </AdminLink>
            .
          </Fact>
          {SETUP[service.id].map(({ label, to, text }) => (
            <Fact key={label} term={label}>
              <AdminLink to={to} className={LINK_CLASS}>
                {text}
              </AdminLink>
            </Fact>
          ))}
          <Fact term="All details">
            <AdminLink to={serviceCardHref(service)} className={LINK_CLASS}>
              {service.name} on Integrations
            </AdminLink>
          </Fact>
        </dl>
      </CardContent>
    </Card>
  );
}

export default function AudioServiceCards() {
  const { results, testing, runTest, persisted, ensurePersisted } = useServiceTests();
  useEffect(() => {
    ensurePersisted();
  }, [ensurePersisted]);

  return (
    <section aria-label="Audio services" className="space-y-3">
      <SectionHeading as="h2" title="Audio services" className="text-lg">
        ElevenLabs speaks and Plaud listens. They do not write, so they have no switch and no place
        in the Priority list: a stored key is what makes one work. Pressing Test asks for the
        account’s status and makes no audio.
      </SectionHeading>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {AUDIO_SERVICES.map((service) => (
          <AudioServiceCard
            key={service.id}
            service={service}
            result={results[service.id]}
            record={persisted[service.id]}
            testing={testing.has(service.id)}
            onTest={() => runTest(service)}
          />
        ))}
      </div>
    </section>
  );
}
