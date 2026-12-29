/**
 * Every Stage card renders (#634).
 *
 * These exist because of what moving them exposed. Lifting the cards out of
 * the page left FIVE references to things their new files did not import —
 * `PROVIDER_OPTIONS`, `BLOG_LANDING_ZONE_OPTIONS`, `getPublishTargetLabel`
 * (twice), `isSupportedDocumentUrl` and a namespaced `imageStage.` call — and
 * `npm run lint` reported **0 errors** for all of them. ESLint does not run
 * `no-undef` on these files, so an unbound identifier is a ReferenceError at
 * render time and silent everywhere else.
 *
 * That is the same failure as #629, where a rename left three `<select>`
 * blocks pointing at dead names and lint, build and every unit test passed
 * because nothing rendered them. A smoke render per card is the cheapest thing
 * that catches the whole class.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';

import StageOneCard from './StageOneCard';
import StageTwoCard from './StageTwoCard';
import StageThreeCard from './StageThreeCard';
import FeedbackCard, { SelectionSummaryCard, WorkflowHeader } from './pageChrome';

const noop = vi.fn();

describe('StageOneCard', () => {
  const props = {
    contentType: 'blog',
    setContentType: noop,
    provider: '',
    setProvider: noop,
    inferredProvider: '',
    blogLandingProvider: '',
    setBlogLandingProvider: noop,
    title: '',
    setTitle: noop,
    publishedDate: '',
    setPublishedDate: noop,
    previewPath: '/azure/blog/x',
    draftReady: false,
  };

  it('renders', () => {
    render(<StageOneCard {...props} />);
    expect(screen.getByText(/Stage 1/)).toBeInTheDocument();
  });

  it('reads the "differs" warning with the provider pull-down, only while it is drawn', () => {
    const { rerender } = render(<StageOneCard {...props} />);
    const provider = screen.getByLabelText('Cloud provider');
    expect(provider).not.toHaveAttribute('aria-describedby');
    rerender(
      <StageOneCard {...props} provider="aws" inferredProvider="azure" hasProviderMismatch />
    );
    expect(provider).toHaveAccessibleDescription(
      'Selected provider differs from URL signal (azure).'
    );
  });

  it('offers every content type', () => {
    render(<StageOneCard {...props} />);
    for (const label of ['Blog', 'Framework', 'Architecture', 'Coder Corner']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});

describe('StageTwoCard', () => {
  const props = {
    contentType: 'blog',
    draftInstructionPrompt: 'prompt',
    setDraftInstructionPrompt: noop,
    supportingDocuments: [],
    handleSupportingDocumentUpload: noop,
    removeSupportingDocument: noop,
    kbDocumentUrl: '',
    setKbDocumentUrl: noop,
    kbDocumentUrls: [],
    addKbDocumentUrl: noop,
    removeKbDocumentUrl: noop,
    sourceUrl: '',
    setSourceUrl: noop,
    kbArticleUrls: [],
    addKbArticleUrl: noop,
    removeKbArticleUrl: noop,
    handleSubmitDraft: noop,
    submittingDraft: false,
    draftReady: false,
    frameworkSourceUrls: '',
    setFrameworkSourceUrls: noop,
    frameworkKnowledgePrompt: '',
    setFrameworkKnowledgePrompt: noop,
    frameworkDiagramPrompt: '',
    setFrameworkDiagramPrompt: noop,
    frameworkImagePrompt: '',
    setFrameworkImagePrompt: noop,
    frameworkConceptSeeds: '',
    setFrameworkConceptSeeds: noop,
  };

  it('renders', () => {
    render(<StageTwoCard {...props} />);
    // /Stage 2/ alone matches a field's hint too, which mentions the stage.
    expect(screen.getByRole('heading', { name: 'Stage 2: Sources' })).toBeInTheDocument();
  });

  it('reads what Submit does with the Submit button', () => {
    render(<StageTwoCard {...props} />);
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveAccessibleDescription(
      /^Submit has the AI write a title/
    );
  });

  it('gates the Add button on a supported document URL', () => {
    // isSupportedDocumentUrl is one of the imports the move dropped.
    const { rerender } = render(<StageTwoCard {...props} kbDocumentUrl="not-a-url" />);
    const disabled = screen.getAllByRole('button').filter((b) => b.disabled).length;
    rerender(<StageTwoCard {...props} kbDocumentUrl="https://e.com/a.pdf" />);
    expect(screen.getAllByRole('button').filter((b) => b.disabled).length).toBeLessThan(disabled);
  });

  it('renders the framework fields only for a framework draft', () => {
    const { rerender } = render(<StageTwoCard {...props} />);
    expect(screen.queryByText(/Framework Source URLs/i)).not.toBeInTheDocument();
    rerender(<StageTwoCard {...props} contentType="framework" />);
    expect(screen.getByText(/Framework Source URLs/i)).toBeInTheDocument();
  });
});

describe('StageThreeCard', () => {
  const props = {
    slotFiles: {},
    setSlotFiles: noop,
    uploadSlotImage: noop,
    uploadingSlot: '',
    slotUrls: {},
    selectedUploaded: {},
    setSelectedUploaded: noop,
    aiTargets: {},
    setAiTargets: noop,
    promptSets: [],
    promptNames: [],
    selectedPromptSet: '',
    selectedPromptName: '',
    handleSelectPromptSet: noop,
    handleSelectPromptName: noop,
    promptLibraryLoading: false,
    promptLibraryStatus: '',
    promptLibraryError: '',
    summaryPrompt: '',
    setSummaryPrompt: noop,
    detailsPrompt: '',
    setDetailsPrompt: noop,
    draftReady: true,
    handleGenerateImages: noop,
    canGenerateImages: false,
    generatingImages: false,
    generationStatus: '',
    generationError: '',
    selectedAiTargets: [],
    generatedSlots: [],
    selectedGenerated: {},
    setSelectedGenerated: noop,
    generatedImages: {},
    removeGeneratedImage: noop,
    generationPromptLogs: {},
    galleryItems: [],
    galleryLoading: false,
    galleryRefreshing: false,
    refreshGalleryItems: noop,
    deleteGalleryItem: noop,
  };

  it('renders', () => {
    render(<StageThreeCard {...props} />);
    expect(screen.getByText(/Stage 3/)).toBeInTheDocument();
  });

  it('reads the lines under the prompt pull-downs and the Generate button out with them', () => {
    const { container, rerender } = render(<StageThreeCard {...props} />);
    const library = screen.getByRole('group', { name: 'Prompt library' });
    expect(library).toHaveAccessibleDescription(
      'Select a saved Prompt set and Prompt name for this page.'
    );
    expect(library).toContainElement(screen.getByLabelText('Prompt name'));
    expect(screen.getByRole('button', { name: 'Generate' })).toHaveAccessibleDescription(
      /Generated images are saved to the/
    );
    expectDescriptionsResolve(container);
    rerender(<StageThreeCard {...props} promptLibraryError="Made-up refusal" />);
    expect(screen.getByRole('group', { name: 'Prompt library' })).toHaveAccessibleDescription(
      'Select a saved Prompt set and Prompt name for this page. Made-up refusal'
    );
    expectDescriptionsResolve(container);
  });

  it('offers a file picker for every slot', () => {
    // SLOT_IMAGE_ACCEPT reached this card through a namespace in the page and
    // would have been a ReferenceError here.
    const { container } = render(<StageThreeCard {...props} />);
    const pickers = container.querySelectorAll('input[type="file"]');
    expect(pickers).toHaveLength(4);
    expect(pickers[0].getAttribute('accept')).toContain('image/');
  });

  it('keeps what the prompt payloads are behind the question mark beside their heading', () => {
    // The section is drawn only once something has been generated (#1951).
    render(
      <StageThreeCard
        {...props}
        generationPromptLogs={{ hero: { slotLabel: 'Hero image', prompt: 'An example prompt.' } }}
      />
    );
    const says = /exact instructions that were sent for each picture the last time/;
    expect(screen.queryByText(says)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'About Generation prompt payloads' }));
    expect(
      screen.getByRole('group', { name: 'About Generation prompt payloads' }).textContent
    ).toMatch(says);
  });

  it('links each generated slot once one exists', () => {
    // A link to the blob, not an inline preview -- the slot list is a list.
    render(
      <StageThreeCard
        {...props}
        generatedSlots={[{ key: 'hero', label: 'Hero image' }]}
        generatedImages={{ hero: '/m/hero.png' }}
        selectedGenerated={{ hero: true }}
      />
    );
    expect(screen.getByRole('link', { name: /Hero image/ }).getAttribute('href')).toBe(
      '/m/hero.png'
    );
  });
});

describe('the page chrome', () => {
  it('renders the step header', () => {
    render(
      <WorkflowHeader
        currentStep={2}
        readinessComplete={false}
        readinessScore={3}
        readinessTotal={10}
      />
    );
    expect(screen.getByText('3 of 10 checks passed')).toBeInTheDocument();
  });

  it('renders the selection summary with the publish target', () => {
    // getPublishTargetLabel is another import the move dropped.
    render(
      <SelectionSummaryCard
        contentType="framework"
        resolvedProvider="Azure"
        resolvedBlogLandingProvider=""
        previewPath="/azure/frameworks/x"
      />
    );
    expect(screen.getAllByText(/Framework/).length).toBeGreaterThan(0);
  });

  it('names the type once: "Type" and "Target" came from one value and always matched (#2064)', () => {
    render(
      <SelectionSummaryCard
        contentType="framework"
        resolvedProvider="Azure"
        resolvedBlogLandingProvider=""
        previewPath="/azure/frameworks/x"
      />
    );
    expect(screen.getByText(/^Type: /)).toBeInTheDocument();
    expect(screen.queryByText(/^Target: /)).toBeNull();
  });

  it('links a success banner to the content queue', () => {
    render(<FeedbackCard variant="success" message="Saved." contentId="abc12345" />);
    expect(screen.getByRole('link').getAttribute('href')).toContain('source=content');
  });

  it('shows an error banner without a link', () => {
    render(<FeedbackCard variant="error" message="It failed." contentId="" />);
    expect(screen.getByText('It failed.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
