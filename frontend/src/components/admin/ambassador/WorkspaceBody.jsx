/**
 * The sections of an application's workspace, as tabs. An application has
 * its evidence checklist, documents, responses, dates and history. Once it
 * is Accepted or Denied the record is the program's profile repository: it
 * keeps documents, dates, history and the past applications filed in it,
 * and has no checklist and no responses, because it is not something to
 * submit. While an application is Submitted it is frozen, and its boxes are
 * switched off.
 */
import React from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PastCycles } from './StateControls';
import {
  DatesSection,
  FilesSection,
  HistorySection,
  NotesSection,
  ResponsesSection,
} from './WorkspaceSections';

/** A section: always there, so nothing typed or opened in it is lost, and hidden unless chosen. */
function Section({ id, children }) {
  return (
    <TabsContent value={id} forceMount className="mt-4 data-[state=inactive]:hidden">
      {children}
    </TabsContent>
  );
}

const withCount = (label, count) => (count ? `${label} (${count})` : label);

/**
 * The sections, each with what it holds counted beside its name. A profile
 * repository has no evidence checklist and no responses: it is not an
 * application to submit, only the program's dates, documents and history.
 */
function sectionList({ application, attached, form, program, profile }) {
  const answered = form.responses.filter((r) => r.questionId.trim() && r.text.trim()).length;
  const asked = program?.applicationQuestions?.length || 0;
  const past = (application.pastCycles || []).length;
  return [
    ...(profile ? [] : [['evidence', withCount('Evidence', attached.length)]]),
    ['documents', withCount('Documents', (application.files || []).length)],
    ...(profile
      ? []
      : [['responses', withCount('Responses', asked ? `${answered} of ${asked}` : answered)]]),
    ['dates', 'Dates and notes'],
    ['history', 'History'],
    ...(profile || past ? [['past', withCount('Past applications', past)]] : []),
  ];
}

export default function WorkspaceBody({
  application,
  program,
  profile,
  frozen,
  busy,
  attached,
  form,
  set,
  setForm,
  files,
  scan,
  technology,
  onSave,
  checklist,
  saveRow,
}) {
  return (
    <>
      {/* Keyed by mode: when the record becomes a profile repository (or an
            application again) the sections change, and the first one opens. */}
      <Tabs
        key={profile ? 'profile' : 'application'}
        defaultValue={profile ? 'documents' : 'evidence'}
      >
        <TabsList
          aria-label="Application sections"
          className="flex h-auto w-full flex-wrap justify-start"
        >
          {sectionList({ application, attached, form, program, profile }).map(([id, label]) => (
            <TabsTrigger key={id} value={id}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        {!profile && (
          <Section id="evidence">
            <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
              {checklist}
            </fieldset>
          </Section>
        )}

        <form onSubmit={onSave} aria-label={profile ? 'Profile details' : 'Application details'}>
          {/* Frozen: the boxes are switched off section by section, so a
                stored document can still be viewed and downloaded, and a
                kept draft can still be discarded. */}
          <>
            <Section id="documents">
              <FilesSection
                application={application}
                files={files}
                scan={scan}
                form={form}
                set={set}
                busy={busy || frozen}
                technology={technology}
              />
            </Section>
            {!profile && (
              <Section id="responses">
                <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
                  <ResponsesSection
                    responses={form.responses}
                    onChange={set('responses')}
                    program={program}
                    evidence={attached}
                    needed={Boolean(scan?.finished)}
                    title={
                      program ? `${program.name} — ${form.title || application.title}` : form.title
                    }
                  />
                </fieldset>
              </Section>
            )}
            <Section id="dates">
              <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
                <div className="space-y-6">
                  <DatesSection
                    form={form}
                    set={set}
                    setForm={setForm}
                    application={application}
                    program={program}
                  />
                  <NotesSection form={form} set={set} />
                </div>
              </fieldset>
            </Section>
            <Section id="history">
              <HistorySection history={application.history} />
            </Section>
            <Section id="past">
              <PastCycles cycles={application.pastCycles} />
            </Section>
            {saveRow}
          </>
        </form>
      </Tabs>
    </>
  );
}
