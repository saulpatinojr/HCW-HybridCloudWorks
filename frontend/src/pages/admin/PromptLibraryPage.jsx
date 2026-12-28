/**
 * Prompt Library: every prompt the site and its owner work with, on one page,
 * by what it makes. Diagrams, pictures in a style, writing, and the jobs built
 * into the site.
 *
 * The page only reads. Each prompt still lives where it is changed (Image
 * Prompts, Forge Studio, the code), and this page links there, so there is no
 * second copy to keep in step. Each part is read on its own: one that fails
 * says so and leaves the others.
 */
import React, { useCallback, useState } from 'react';
import { getJSON } from '@/lib/api';
import { getAiRouting } from '@/lib/aiEngine';
import { DIAGRAM_JOBS } from '@/data/diagramPrompts';
import EmptyState from '@/components/admin/shared/EmptyState';
import LabelledSearch from '@/components/admin/shared/LabelledSearch';
import PageHeader from '@/components/admin/shared/PageHeader';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import DiagramPrompts from '@/components/admin/prompt-library/DiagramPrompts';
import PictureStyles from '@/components/admin/prompt-library/PictureStyles';
import SiteJobs from '@/components/admin/prompt-library/SiteJobs';
import WritingPrompt from '@/components/admin/prompt-library/WritingPrompt';
import {
  jobRows,
  matches,
  setRows,
  writingPrompt,
} from '@/components/admin/prompt-library/libraryModel';
import { asConfigTree, buildPromptLibrary } from '@/hooks/imagePromptLibrary';
import { useStylePacks } from '@/hooks/useStylePacks';

const HELP = [
  'Find a prompt by what you want to make, copy it, and use it in the site or in another assistant.',
  'For a diagram, pick a design or paste a section of an article. The prompt fills itself in.',
  'To change a prompt, follow the link on its card. This page keeps no copy of its own.',
];

const readSets = async () =>
  setRows(buildPromptLibrary(asConfigTree(await getJSON('cms/image-prompts'))));
const readWriting = async () => (await getJSON('getForgeConfig')).prompts;
const readJobs = async () => jobRows((await getAiRouting()).catalogue);

const NONE = Object.freeze([]);
const describeError = (error) => error?.message || 'Try again in a moment.';
const LIST = { empty: NONE, describeError };
const ONE = { empty: null, describeError };

export default function PromptLibraryPage() {
  const [query, setQuery] = useState('');
  const sets = useGuardedLoad(readSets, LIST);
  const writing = useGuardedLoad(readWriting, ONE);
  const jobs = useGuardedLoad(readJobs, LIST);
  const stylePacks = useStylePacks();

  const searching = query.trim() !== '';
  const found = useCallback((...texts) => matches(query, texts), [query]);

  const diagrams = DIAGRAM_JOBS.filter((job) => found('diagram', job.name, job.use));
  const packs = stylePacks.packs.filter((pack) => found('style pack', pack.name, pack.use));
  const shownSets = sets.data.filter((row) => found('image set', row.name, row.use, row.prompt));
  const shownJobs = jobs.data.filter((job) => found(job.label, job.description, job.route));
  const showPictures = !searching || packs.length + shownSets.length > 0;
  const showWriting = found('writing draft voice', writing.data && writingPrompt(writing.data));
  const showJobs = !searching || shownJobs.length > 0;
  const nothing = !(diagrams.length || showPictures || showWriting || showJobs);

  return (
    <div className="space-y-6">
      <PageHeader help={HELP} />
      <LabelledSearch
        id="prompt-library-search"
        label="Search the prompts"
        placeholder="diagram, cover, caption"
        value={query}
        onChange={setQuery}
        className="max-w-md"
      />
      {diagrams.length > 0 && <DiagramPrompts jobs={diagrams} />}
      {showPictures && (
        <PictureStyles
          packs={packs}
          packsError={stylePacks.error}
          sets={shownSets}
          setsError={sets.error}
          loading={sets.loading}
          searching={searching}
        />
      )}
      {showWriting && <WritingPrompt prompts={writing.data} error={writing.error} />}
      {showJobs && (
        <SiteJobs
          jobs={shownJobs}
          error={jobs.error}
          loading={jobs.loading}
          searching={searching}
        />
      )}
      {nothing && (
        <EmptyState
          variant="filtered"
          title="No prompt matches"
          description="Try another word, or clear the search to see all of them."
        />
      )}
    </div>
  );
}
