import React, { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Code, BookOpen, Layers, ExternalLink } from 'lucide-react';
import ReviewBoardShell, {
  MetadataSelect,
  TextareaCard,
} from '@/components/admin/ReviewBoardShell';
import ArticleTopicSelect from '@/components/admin/shared/ArticleTopicSelect';
import CardHeading from '@/components/admin/shared/CardHeading';
import {
  hasPublishedAddress,
  PUBLISHED_ADDRESS_HINT,
} from '@/components/admin/blog-review/blogReviewModel';
import FrameworkChoice from '@/components/admin/framework-board/FrameworkChoice';
import FrameworkPartsEditor from '@/components/admin/framework-board/FrameworkPartsEditor';
import FrameworkScoresEditor from '@/components/admin/framework-board/FrameworkScoresEditor';
import {
  frameworkSavePayload,
  initialFrameworkForm,
} from '@/components/admin/framework-board/frameworkBoardModel';
import {
  FRAMEWORK_STRUCTURE_OPTIONS,
  frameworkProviderOptions,
} from '@/components/admin/framework-board/frameworkChoices';
import { FRAMEWORK_WORDS } from '@/components/admin/framework-board/frameworkWords';

// The form's fields and what a save sends are in frameworkBoardModel.js;
// re-exported because the shell's test reads the form from here.
export { initialFrameworkForm };

/** The Pillars tab's list typed one item per line. The parts have their own editor. */
const PATTERNS_LIST = {
  title: 'Architecture patterns',
  ariaLabel: 'Architecture patterns, one per line',
  className: 'min-h-25 font-mono text-sm',
  placeholder: 'Event-Driven\nMicroservices\nMulti-Region',
  help: 'One pattern per line',
};

/**
 * Framework Review Board
 * Specialized admin editor for "Framework" content type. Its parts are
 * edited a row at a time and its scores start empty; both are saved in the
 * shape lib/frameworkShape.js describes, which the publish check accepts.
 *
 * The two-column chrome (title, summary, Delete / Save / Publish, tabs) is
 * ReviewBoardShell, shared with the Architecture board (ADR 0033 §2); this
 * file is the framework's own fields.
 */
export default function FrameworkReviewBoard({ blog, onSave, onPublish, onDelete, saving, error }) {
  // The documentation link box names the line under it as its description.
  const docLinkHintId = useId();
  const [formData, setFormData] = useState(() => initialFrameworkForm(blog));

  const handleChange = (field, value) => setFormData((prev) => ({ ...prev, [field]: value }));

  // A change to the parts marks them as touched: from then on the rows are
  // the owner's word, and a save may clear the older key-pillars list.
  const handlePartsChange = (rows) =>
    setFormData((prev) => ({ ...prev, frameworkConcepts: rows, partsTouched: true }));

  // A change to the scores marks them as touched, so a save sends them.
  // Untouched scores are not sent, so a save cannot clear ones stored meanwhile.
  const handleScoresChange = (rows) =>
    setFormData((prev) => ({ ...prev, maturityScores: rows, scoresTouched: true }));

  const aside = (
    <>
      <FrameworkScoresEditor
        provider={formData.cloudProvider}
        rows={formData.maturityScores}
        legacyCount={formData.legacyScoreCount}
        onChange={handleScoresChange}
      />

      {/* Metadata Card */}
      <Card className="bg-card/50">
        <CardHeading
          title="Metadata"
          titleClassName="text-sm font-semibold text-muted-foreground"
        />
        <CardContent className="space-y-4">
          <FrameworkChoice
            id="fw-cloud-provider"
            label={FRAMEWORK_WORDS.provider}
            value={formData.cloudProvider}
            onChange={(value) => handleChange('cloudProvider', value)}
            options={frameworkProviderOptions(formData.cloudProvider)}
            emptyLabel={FRAMEWORK_WORDS.noProvider}
          />
          <FrameworkChoice
            id="fw-structure"
            label={FRAMEWORK_WORDS.structure}
            value={formData.structure}
            onChange={(value) => handleChange('structure', value)}
            options={FRAMEWORK_STRUCTURE_OPTIONS}
            emptyLabel={FRAMEWORK_WORDS.noStructure}
          />
          <MetadataSelect
            id="fw-complexity"
            label="Complexity"
            value={formData.complexity}
            onChange={(value) => handleChange('complexity', value)}
            options={['Foundation', 'Intermediate', 'Advanced']}
          />
          <div>
            <label htmlFor="fw-category" className="font-semibold text-muted-foreground text-base">
              Category
            </label>
            <Input
              id="fw-category"
              value={formData.category}
              onChange={(e) => handleChange('category', e.target.value)}
              className="mt-1"
              placeholder="Architecture, Security, FinOps..."
            />
          </div>
          <ArticleTopicSelect
            value={formData.topic}
            onChange={(value) => handleChange('topic', value)}
            disabled={hasPublishedAddress(blog)}
            hint={hasPublishedAddress(blog) ? PUBLISHED_ADDRESS_HINT : undefined}
          />
        </CardContent>
      </Card>
    </>
  );

  const lines = (field) => (formData[field] || []).join('\n');
  const setLines = (field) => (e) =>
    handleChange(
      field,
      e.target.value
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
    );

  const tabs = [
    {
      value: 'overview',
      label: 'Overview',
      icon: BookOpen,
      className: 'mt-0 h-full',
      content: (
        <Card className="h-full">
          <CardContent className="h-full p-0">
            <div className="p-4 space-y-4">
              <label htmlFor="fw-overview" className="sr-only">
                HTML overview
              </label>
              <Textarea
                id="fw-overview"
                value={formData.overviewHtml}
                onChange={(e) => handleChange('overviewHtml', e.target.value)}
                className="w-full min-h-65 border-none resize-none p-0 font-mono"
                placeholder="HTML overview content for the Overview tab..."
              />
              <div>
                <label
                  htmlFor="framework-architecture-recommendation"
                  className="font-semibold text-muted-foreground text-base"
                >
                  Architecture recommendation
                </label>
                <Textarea
                  id="framework-architecture-recommendation"
                  value={formData.architectureRecommendation}
                  onChange={(e) => handleChange('architectureRecommendation', e.target.value)}
                  className="min-h-22.5 mt-2"
                  placeholder="Recommendation pane content shown under concept selections."
                />
              </div>
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      value: 'pillars',
      label: 'Pillars',
      icon: Layers,
      content: (
        <>
          <FrameworkPartsEditor rows={formData.frameworkConcepts} onChange={handlePartsChange} />
          <TextareaCard
            {...PATTERNS_LIST}
            value={lines('patterns')}
            onChange={(value) => handleChange('patterns', value.split('\n').filter(Boolean))}
          />
        </>
      ),
    },
    {
      value: 'implementation',
      label: 'IaC',
      icon: Code,
      content: (
        <>
          <Card>
            <CardHeading title="CLI command example" titleClassName="text-sm" />
            <CardContent>
              <Textarea
                value={formData.commandExample}
                onChange={(e) => handleChange('commandExample', e.target.value)}
                aria-label="CLI command example"
                className="min-h-20 font-mono"
                placeholder="aws wellarchitected list-workloads --region us-east-1"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeading
              title="Terraform / IaC"
              titleClassName="text-sm"
              actions={<Badge variant="outline">HCL</Badge>}
            />
            <CardContent className="p-0">
              <Textarea
                value={formData.terraformCode}
                onChange={(e) => handleChange('terraformCode', e.target.value)}
                aria-label="Terraform code"
                className="w-full min-h-75 rounded-t-none rounded-b-[calc(var(--r-in)-1px)] border-none resize-none p-4 font-mono bg-muted text-foreground"
                placeholder="# Resource definitions..."
                spellCheck={false}
              />
            </CardContent>
          </Card>
        </>
      ),
    },
    {
      value: 'resources',
      label: 'Resources',
      icon: ExternalLink,
      content: (
        <>
          <Card>
            <CardHeading title="Official documentation URL" titleClassName="text-sm" />
            <CardContent>
              <Input
                value={formData.docLink}
                onChange={(e) => handleChange('docLink', e.target.value)}
                aria-label="Official documentation URL"
                aria-describedby={docLinkHintId}
                className="font-mono"
                placeholder="https://docs.provider.com/framework/welcome.html"
              />
              <p id={docLinkHintId} className="mt-2 mb-0 text-sm text-muted-foreground">
                This appears on the Resources tab and the header button.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeading title="Official source URLs" titleClassName="text-sm" />
            <CardContent>
              <Textarea
                value={lines('frameworkSourceUrls')}
                onChange={setLines('frameworkSourceUrls')}
                aria-label="Official source URLs, one per line"
                className="min-h-30 font-mono"
                placeholder="https://learn.microsoft.com/...
https://docs.aws.amazon.com/..."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeading title="AI and scraping prompt metadata" titleClassName="text-sm" />
            <CardContent className="space-y-3">
              {[
                ['frameworkKnowledgePrompt', 'framework-knowledge-prompt', 'Knowledge Prompt'],
                ['frameworkDiagramPrompt', 'framework-diagram-prompt', 'Diagram Prompt'],
                ['frameworkImagePrompt', 'framework-image-prompt', 'Image Prompt'],
              ].map(([field, id, label]) => (
                <div key={field}>
                  <label htmlFor={id} className="font-semibold text-muted-foreground text-base">
                    {label}
                  </label>
                  <Textarea
                    id={id}
                    value={formData[field]}
                    onChange={(e) => handleChange(field, e.target.value)}
                    className="min-h-17.5 mt-1"
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      ),
    },
  ];

  return (
    <ReviewBoardShell
      title={formData.title}
      summary={formData.summary}
      onTitleChange={(value) => handleChange('title', value)}
      onSummaryChange={(value) => handleChange('summary', value)}
      titlePlaceholder="Framework Title"
      summaryPlaceholder="Short description / executive summary..."
      saving={saving}
      error={error}
      onSave={() => onSave(frameworkSavePayload(formData))}
      onPublish={() => onPublish(frameworkSavePayload(formData))}
      onDelete={onDelete ? () => onDelete() : undefined}
      aside={aside}
      tabs={tabs}
    />
  );
}
