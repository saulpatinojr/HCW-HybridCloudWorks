/**
 * Generate — pick a certification, ground it on owner-supplied pages or videos
 * (#433), and run. The form and the grounding panel are one duty: both describe
 * the run that is about to happen. The result is a COURSE in the Library
 * (ADR 0033 §4): one lesson per scored area, drafts until approved.
 *
 * The form lives here rather than in the hook because nothing else reads it.
 * The run itself does not: `hub.generate` owns `generating` and `progress`, so
 * a run keeps reporting while the operator is on another tab.
 *
 * The exam code can be picked instead of typed (#1984): the Pick button
 * beside it lists the certifications the Certifications Page holds, in the
 * shared picker (components/admin/shared/PickRecordButton.jsx). A pick fills
 * the exam code, the study guide link the certification stores, the title
 * and, when it can be told, the platform, and never replaces what the owner
 * typed or chose. The link lands in the Study guide link box, so the owner
 * sees what will be fetched before starting the run. generateForm.js has the
 * rules.
 *
 * What a run is, is behind the question mark beside the card's heading
 * (#1951). What pressing Generate does (how long it takes, that a second run
 * adds a take and keeps the approval, and what it costs) stays on the page,
 * under the button.
 */
import React, { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Play } from 'lucide-react';
import { Link } from 'react-router';
import PickNote from '@/components/admin/shared/PickNote';
import PickRecordButton, { PickRow } from '@/components/admin/shared/PickRecordButton';
import { GENERATE_PLATFORMS, GITHUB_GENERATE_NOTE } from '@/lib/listenAndLearn';
import SourceGroundingPanel from '@/pages/admin/SourceGroundingPanel';
import { tabHref } from '@/components/admin/ai-engine/tabs';
import { count, useElevenLabsStatus } from '@/components/admin/platform-settings/useElevenLabs';
import { formatCost, providerName } from './episodeView';
import {
  CERTIFICATION_FIELDS,
  EMPTY_GENERATE_FORM,
  NOTHING_PICKED,
  formWithPickedCertification,
  wroteAfterOwnChange,
} from './generateForm';

const PICK_DESCRIPTION =
  'Press one to fill the exam code, the study guide link and the title from it. What you have typed is kept, and every box can still be typed in.';

/** The id of the line under Exam code, which the Pick button is described by. */
const PICK_NOTE_ID = 'generate-pick-note';

/**
 * The model a run will read with (ADR 0034 slice 5, #860): the Listen &
 * Learn speech task's, as `GET cms/listen-and-learn/speech-options` reports
 * it. Nothing here chooses it; the line says where to.
 */
export function VoiceModelLine({ catalog }) {
  const model = catalog?.model;
  const tasks = tabHref('routing');
  let said;
  if (catalog?.error) said = <>The voice model could not be read: {catalog.error}.</>;
  else if (!catalog) said = <>Reading the voice model…</>;
  else if (model?.error) said = <>No voice model is eligible right now: {model.error}</>;
  else if (model?.model) {
    said = (
      <>
        This run is read with <code className="text-foreground">{model.model}</code>
        {model.provider ? ` via ${providerName(model.provider)}` : ''}.
      </>
    );
  } else said = <>The voice model is the Listen &amp; Learn speech task&apos;s.</>;
  return (
    <p className="text-xs text-muted-foreground" data-testid="voice-model-line">
      {said} The model is chosen under{' '}
      <Link to={tasks} className="text-primary underline underline-offset-4">
        AI Engine → Tasks
      </Link>
      .
    </p>
  );
}

/** The most lessons one study guide makes. */
const MAX_LESSONS = 8;

/**
 * The credits a full run can need beside the credits left this month, from
 * the same ElevenLabs reading the Audio settings show. Drawn only for a
 * server that says what an episode needs (ADR 0055). The server checks again
 * before it spends anything; this lets the owner see it first.
 */
function CreditsLine({ model }) {
  const perLesson = model?.perEpisodeCredits;
  const known = typeof perLesson === 'number';
  const { status, loading, error } = useElevenLabsStatus(known);
  if (!known) return null;
  const most = perLesson * MAX_LESSONS;
  const left = status?.subscription?.creditsLeft;
  const readable = typeof left === 'number';
  const short = readable && left < most;
  let said = `ElevenLabs has ${count(left)} left this month.`;
  if (loading) said = 'Reading the credits left…';
  else if (error || !readable) said = 'The credits left could not be read; the run checks them.';
  return (
    <p
      className={`text-xs ${short ? 'text-warn' : 'text-muted-foreground'}`}
      data-testid="credits-line"
    >
      Up to {count(perLesson)} credits per lesson, so up to {count(most)} for a guide with{' '}
      {MAX_LESSONS} lessons. {said}
      {short
        ? ' That may not cover a full guide: the run is refused before it starts when it needs more than is left.'
        : ''}
    </p>
  );
}

/**
 * Exam code, with the button that fills the form from a certification, and
 * the line that says what the last pick filled and what it left alone
 * (PickNote, which says how a screen reader gets to hear it).
 *
 * No `needsLink` on the button: the form takes a certification's code, not
 * its link, so one without a link can be picked like any other.
 */
function ExamCodeField({ value, note, onChange, onPick }) {
  return (
    // No gap under the label, so the box lines up with Platform's beside it.
    <div className="text-xs font-medium">
      <label htmlFor="generate-exam" className="block">
        Exam code
      </label>
      <PickRow
        action={
          <PickRecordButton
            source="certifications"
            label="Pick a certification"
            description={PICK_DESCRIPTION}
            describedBy={PICK_NOTE_ID}
            fields={CERTIFICATION_FIELDS}
            detailField="examCode"
            onPick={onPick}
          />
        }
      >
        {/* Named by the label above, through its id. */}
        <Input
          id="generate-exam"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="AZ-104"
          aria-describedby={PICK_NOTE_ID}
          required
        />
      </PickRow>
      {/* While it is empty it has no gap above it either, so the form is as tall as it was. */}
      <PickNote id={PICK_NOTE_ID} className="mt-1 empty:mt-0">
        {note}
      </PickNote>
    </div>
  );
}

export default function GenerateTab({ hub }) {
  const { generating, progress, catalog, loadSets, openSet, generate } = hub;
  const [form, setForm] = useState(EMPTY_GENERATE_FORM);
  // What the last pick wrote in each box, and the line that says what it
  // filled. Kept beside the form and not in it, because the whole form is
  // what a run is started with.
  const [picked, setPicked] = useState({ wrote: NOTHING_PICKED, note: '' });

  // The owner types in a box a pick may fill, or chooses the platform: the
  // value is theirs from then on, so no later pick replaces it.
  const own = (name) => (value) => {
    setForm((f) => ({ ...f, [name]: value }));
    setPicked((was) => ({ ...was, wrote: wroteAfterOwnChange(was.wrote, name) }));
  };

  const onPick = (row) => {
    const next = formWithPickedCertification(form, picked.wrote, row);
    setForm(next.form);
    setPicked({ wrote: next.wrote, note: next.note });
  };

  // What one lesson is expected to cost with the model that will run: the
  // task's, priced by the server at the script ceiling (speech-options).
  const effective = catalog?.model?.model || null;
  const perEpisode = catalog?.model?.perEpisodeUsd;

  const onSubmit = (event) => {
    event.preventDefault();
    generate({ ...form });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading title="Generate a course" titleClassName="text-base">
          <p>
            Makes one lesson for each scored area of a certification&apos;s study guide, each saved
            as a draft until it is approved. Lessons come from the official study guide and nothing
            else. A lesson the new guide no longer lists is marked &ldquo;Not in current
            guide&rdquo; in the Library, not removed. Runs are read by ElevenLabs, in the voices
            chosen for Learning.
          </p>
          <p className="mb-0">{GITHUB_GENERATE_NOTE}</p>
        </CardHeading>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label htmlFor="generate-platform" className="space-y-1 text-xs font-medium">
                <span>Platform</span>
                <select
                  id="generate-platform"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={form.platform}
                  onChange={(e) => own('platform')(e.target.value)}
                >
                  {GENERATE_PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <ExamCodeField
                value={form.examCode}
                note={picked.note}
                onChange={own('examCode')}
                onPick={onPick}
              />
            </div>
            <label htmlFor="generate-guide" className="block space-y-1 text-xs font-medium">
              <span>Study guide link</span>
              <Input
                id="generate-guide"
                type="url"
                value={form.studyGuideUrl}
                onChange={(e) => own('studyGuideUrl')(e.target.value)}
                placeholder="https://learn.microsoft.com/credentials/certifications/resources/study-guides/az-104"
                required
              />
            </label>
            <label htmlFor="generate-title" className="block space-y-1 text-xs font-medium">
              <span>Certification title (optional)</span>
              <Input
                id="generate-title"
                value={form.certTitle}
                onChange={(e) => own('certTitle')(e.target.value)}
                placeholder="Azure Administrator Associate"
              />
            </label>
            <VoiceModelLine catalog={catalog} />
            <CreditsLine model={catalog?.model} />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={generating} aria-describedby="generate-run-hint">
                {generating ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="mr-2 h-4 w-4" aria-hidden="true" />
                )}
                Generate
              </Button>
              <span className="text-xs text-muted-foreground" aria-live="polite">
                {progress ||
                  (typeof perEpisode === 'number'
                    ? `Up to ${formatCost(perEpisode)} per lesson with ${effective}; a guide has at most ${MAX_LESSONS}.`
                    : null)}
              </span>
            </div>
            {/* What the button does, so it stays beside the button. */}
            <p id="generate-run-hint" className="last:mb-0 text-xs text-muted-foreground">
              A run takes several minutes and saves each lesson as it finishes, so a run that times
              out still leaves the finished lessons. Running an exam code again adds a new take to
              each lesson and keeps its approval and your renames. The expected spend is shown here
              as soon as the run is accepted; the actual spend is logged on the AI Engine&apos;s
              Usage &amp; Cost tab.
            </p>
          </form>
        </CardContent>
      </Card>

      <SourceGroundingPanel
        platform={form.platform}
        examCode={form.examCode}
        certTitle={form.certTitle}
        onDone={async () => {
          await loadSets();
          if (form.examCode) await openSet(form.platform, form.examCode);
        }}
      />
    </div>
  );
}
