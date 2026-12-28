/**
 * Catalogue — every lab the site offers, and where each is published
 * (ADR 0033 "Labs"; the hub managed only the job runner before).
 *
 * The rows are the catalogue (data/labs/catalogue.js), which is a repository
 * file: adding or changing a lab is a pull request, so this tab has no
 * editor and says so. What it does have per row: the provider hubs the lab
 * is listed under, its difficulty, duration and step count, whether it is
 * listed publicly, the runner job type that checks it, a link to its public
 * page, and **Validate**, which enqueues that job type with the lab's own
 * sample payload through the same `enqueueLabJob` the Console uses and then
 * opens the Console on the job, so the operator watches the runner answer
 * exactly what a learner's check would.
 */
import React, { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { ExternalLink, Eye, EyeOff, Loader2, PlayCircle } from 'lucide-react';
import SettingChip from '@/components/admin/shared/SettingChip';
import EmptyState from '@/components/admin/shared/EmptyState';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { postJSON } from '@/lib/api';
import { DIFFICULTY_LABELS, labPanePath, labs, primaryProvider } from '@/data/labs/catalogue';
import { providerName } from '@/components/labs/labsWords';
import { labStatusInfo } from './labsView';

/**
 * Validate: enqueue the lab's validation job with its sample payload, then
 * hand the job to the Console. Nothing is offered for a lab with no
 * validation; a lab whose job type the runner's allowlist does not carry
 * says so instead of failing on submit.
 */
function ValidateButton({ lab, jobTypes, onWatchJob }) {
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  if (!lab.validation) {
    return <span className="text-sm text-muted-foreground">No runner check</span>;
  }
  const offered = jobTypes.some((entry) => entry.type === lab.validation.jobType);
  if (!offered) {
    return (
      <span
        className="text-sm text-muted-foreground"
        title="The runner does not offer this job type"
      >
        {lab.validation.jobType} not offered
      </span>
    );
  }
  const submit = async () => {
    setSubmitting(true);
    try {
      const res = await postJSON('enqueueLabJob', {
        type: lab.validation.jobType,
        payload: lab.validation.samplePayload,
        payloadEncoding: lab.validation.payloadEncoding,
      });
      toast({
        title: 'Validation queued',
        description: `${lab.validation.jobType} for ${lab.title} → ${res.jobId}`,
      });
      onWatchJob(res.jobId, lab.validation.jobType);
    } catch (err) {
      toast({ title: 'Validate failed', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={submit}
      disabled={submitting}
      aria-label={`Validate ${lab.title}`}
      className="gap-2"
    >
      {submitting ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <PlayCircle className="h-4 w-4" aria-hidden="true" />
      )}
      Validate
    </Button>
  );
}

export function LabRow({ lab, jobTypes, onWatchJob }) {
  const publicPath = labPanePath(primaryProvider(lab), lab.id);
  return (
    <tr className="border-b border-border/50 last:border-0 align-top" data-lab={lab.id}>
      <td className="space-y-0.5 px-3 py-3">
        <p className="font-semibold">{lab.title}</p>
        <p className="last:mb-0 font-mono text-xs text-muted-foreground">{lab.id}</p>
      </td>
      <td className="px-3 py-3">{lab.providers.map(providerName).join(', ')}</td>
      <td className="px-3 py-3">{DIFFICULTY_LABELS[lab.difficulty]}</td>
      <td className="px-3 py-3 whitespace-nowrap">{lab.estimatedMinutes} min</td>
      <td className="px-3 py-3">{lab.steps.length}</td>
      <td className="px-3 py-3">
        <SettingChip status={labStatusInfo(lab)} icon={lab.status === 'available' ? Eye : EyeOff} />
      </td>
      <td className="px-3 py-3 font-mono">{lab.validation?.jobType ?? '—'}</td>
      <td className="px-3 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={publicPath}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4 hover:text-primary"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Public page
            <span className="sr-only"> for {lab.title} (opens in a new tab)</span>
          </a>
          <ValidateButton lab={lab} jobTypes={jobTypes} onWatchJob={onWatchJob} />
        </div>
      </td>
    </tr>
  );
}

export default function CatalogueTab({ hub }) {
  const { jobTypes, onWatchJob } = hub;
  if (labs.length === 0) {
    return (
      <EmptyState
        title="The catalogue is empty"
        description="A lab is a row in frontend/src/data/labs/catalogue.js plus one entry in the workspace template; add the first one in a pull request."
      />
    );
  }
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <SectionHeading as="h2" title="Every lab">
          Every lab the site offers, in catalogue order. The catalogue is a file in the repository,
          so a new lab or a changed step is a pull request, not something this tab edits.
        </SectionHeading>
        {/* What the button does, so it stays on the page above the rows. */}
        <p className="last:mb-0 text-sm text-muted-foreground">
          Validate runs that lab&apos;s check on the lab host with its sample payload, then opens
          the Console on the job.
        </p>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="px-3 py-3 font-semibold">Lab</th>
              <th className="px-3 py-3 font-semibold">Providers</th>
              <th className="px-3 py-3 font-semibold">Difficulty</th>
              <th className="px-3 py-3 font-semibold">Duration</th>
              <th className="px-3 py-3 font-semibold">Steps</th>
              <th className="px-3 py-3 font-semibold">Status</th>
              <th className="px-3 py-3 font-semibold">Check</th>
              <th className="px-3 py-3 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {labs.map((lab) => (
              <LabRow key={lab.id} lab={lab} jobTypes={jobTypes} onWatchJob={onWatchJob} />
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
