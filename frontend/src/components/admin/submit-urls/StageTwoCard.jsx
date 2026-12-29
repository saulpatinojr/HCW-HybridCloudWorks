/**
 * Stage 2: source URLs, supporting documents, and the generate-draft button.
 *
 * The machinery behind every handler here is in draftStage.js (#636); this is
 * only the markup.
 */
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Loader2, Link2, X } from 'lucide-react';
import { isSupportedDocumentUrl } from './draftStage';

/**
 * One removable entry: a label, an optional subtitle, and an X.
 *
 * Stage 2 drew this three times — for files, document URLs and Articles added —
 * with only the remove handler differing between the last two.
 */
function RemovableRow({ label, subtitle, onRemove }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2 text-sm">
      <div className="min-w-0">
        <p className="mb-0 truncate font-medium">{label}</p>
        {subtitle && <p className="mb-0 text-muted-foreground">{subtitle}</p>}
      </div>
      <Button
        type="button"
        variant="destructive"
        size="icon"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** The bordered box those rows sit in, or nothing when the list is empty. */
function RemovableList({ title, items, children }) {
  if (items.length === 0) return null;
  const rows = <div className="space-y-2">{items.map(children)}</div>;
  if (!title) return rows;
  return (
    <div className="space-y-2 rounded-md border border-border/70 p-3">
      <Label>{title}</Label>
      {rows}
    </div>
  );
}

/** The five extra fields a framework draft carries and no other type does. */
function FrameworkFields({
  frameworkSourceUrls,
  setFrameworkSourceUrls,
  frameworkKnowledgePrompt,
  setFrameworkKnowledgePrompt,
  frameworkDiagramPrompt,
  setFrameworkDiagramPrompt,
  frameworkImagePrompt,
  setFrameworkImagePrompt,
  frameworkConceptSeeds,
  setFrameworkConceptSeeds,
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2 md:col-span-2">
        <Label htmlFor="stage-two-framework-urls">Official framework source URLs</Label>
        <Textarea
          aria-describedby="stage-two-framework-urls-hint"
          id="stage-two-framework-urls"
          value={frameworkSourceUrls}
          onChange={(e) => setFrameworkSourceUrls(e.target.value)}
          placeholder="https://learn.microsoft.com/...&#10;https://docs.aws.amazon.com/..."
          className="min-h-25 font-mono"
        />
        <p id="stage-two-framework-urls-hint" className="last:mb-0 text-sm text-muted-foreground">
          Firecrawl/AI ingestion metadata source list. One URL per line.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-knowledge-prompt">Knowledge prompt</Label>
        <Textarea
          id="stage-two-knowledge-prompt"
          value={frameworkKnowledgePrompt}
          onChange={(e) => setFrameworkKnowledgePrompt(e.target.value)}
          placeholder="Extract principles, controls, implementation guidance, and measurable outcomes."
          className="min-h-22.5"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-diagram-prompt">Diagram prompt</Label>
        <Textarea
          id="stage-two-diagram-prompt"
          value={frameworkDiagramPrompt}
          onChange={(e) => setFrameworkDiagramPrompt(e.target.value)}
          placeholder="Generate node relationships for an interactive framework map."
          className="min-h-22.5"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-image-prompt">Image prompt</Label>
        <Textarea
          id="stage-two-image-prompt"
          value={frameworkImagePrompt}
          onChange={(e) => setFrameworkImagePrompt(e.target.value)}
          placeholder="Visual style prompt for framework hero/diagram imagery."
          className="min-h-20"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-concept-seeds">Concept seeds</Label>
        <Textarea
          id="stage-two-concept-seeds"
          value={frameworkConceptSeeds}
          onChange={(e) => setFrameworkConceptSeeds(e.target.value)}
          placeholder="Security posture&#10;Reliability guardrails&#10;Cost governance"
          className="min-h-20"
        />
      </div>
    </div>
  );
}

export default function StageTwoCard({
  contentType,
  draftInstructionPrompt,
  setDraftInstructionPrompt,
  supportingDocuments,
  handleSupportingDocumentUpload,
  removeSupportingDocument,
  kbDocumentUrl,
  setKbDocumentUrl,
  kbDocumentUrls,
  addKbDocumentUrl,
  removeKbDocumentUrl,
  sourceUrl,
  setSourceUrl,
  kbArticleUrls,
  addKbArticleUrl,
  removeKbArticleUrl,
  handleSubmitDraft,
  submittingDraft,
  draftReady,
  frameworkSourceUrls,
  setFrameworkSourceUrls,
  frameworkKnowledgePrompt,
  setFrameworkKnowledgePrompt,
  frameworkDiagramPrompt,
  setFrameworkDiagramPrompt,
  frameworkImagePrompt,
  setFrameworkImagePrompt,
  frameworkConceptSeeds,
  setFrameworkConceptSeeds,
}) {
  return (
    <Card>
      <CardHeading title="Stage 2: Sources" titleClassName="text-base">
        URL submission: give the address of the article the draft is written from and, if you like,
        supporting files and your own instructions. Submit writes the draft and keeps it in this
        browser tab only. It is stored on the site when you save it in Stage 4.
      </CardHeading>
      <CardContent className="space-y-4">
        <div className="rounded-xl border border-border p-4 md:p-6 space-y-4">
          {contentType === 'framework' && (
            <FrameworkFields
              frameworkSourceUrls={frameworkSourceUrls}
              setFrameworkSourceUrls={setFrameworkSourceUrls}
              frameworkKnowledgePrompt={frameworkKnowledgePrompt}
              setFrameworkKnowledgePrompt={setFrameworkKnowledgePrompt}
              frameworkDiagramPrompt={frameworkDiagramPrompt}
              setFrameworkDiagramPrompt={setFrameworkDiagramPrompt}
              frameworkImagePrompt={frameworkImagePrompt}
              setFrameworkImagePrompt={setFrameworkImagePrompt}
              frameworkConceptSeeds={frameworkConceptSeeds}
              setFrameworkConceptSeeds={setFrameworkConceptSeeds}
            />
          )}

          <div
            className={
              contentType === 'framework' ? 'pt-4 border-t border-border space-y-4' : 'space-y-4'
            }
          >
            <div className="space-y-2">
              <Label htmlFor="stage-two-tailoring-prompt">Instructions for the AI (optional)</Label>
              <Textarea
                aria-describedby="stage-two-tailoring-prompt-hint"
                id="stage-two-tailoring-prompt"
                value={draftInstructionPrompt}
                onChange={(e) => setDraftInstructionPrompt(e.target.value)}
                placeholder="Adjust how the AI should generate the draft."
                className="min-h-30"
              />
              <p
                id="stage-two-tailoring-prompt-hint"
                className="last:mb-0 text-sm text-muted-foreground"
              >
                This is what the AI is told today. Change it to steer the title, summary, text and
                image prompts.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="stage-two-documents">
                Supporting documents (up to 5, PDF or TXT)
              </Label>
              <Input
                aria-describedby="stage-two-documents-hint"
                id="stage-two-documents"
                type="file"
                accept=".pdf,.txt,text/plain,application/pdf"
                multiple
                onChange={handleSupportingDocumentUpload}
              />
              <p id="stage-two-documents-hint" className="last:mb-0 text-sm text-muted-foreground">
                These are sent with the URL when you press Submit, and are not kept if you leave
                this page. Use this for private files.
              </p>
            </div>

            <RemovableList title="Files added" items={supportingDocuments}>
              {(doc) => (
                <RemovableRow
                  key={doc.id}
                  label={doc.name}
                  subtitle={`${doc.kind.toUpperCase()} · ${Math.max(1, Math.round(doc.size / 1024))} KB`}
                  onRemove={() => removeSupportingDocument(doc.id)}
                />
              )}
            </RemovableList>

            <div className="space-y-2 rounded-md border border-border/70 p-3">
              <Label htmlFor="stage-two-kb-url">Links to documents</Label>
              <div className="flex flex-col lg:flex-row gap-2">
                <Input
                  aria-describedby="stage-two-kb-url-hint"
                  id="stage-two-kb-url"
                  value={kbDocumentUrl}
                  onChange={(e) => setKbDocumentUrl(e.target.value)}
                  placeholder="https://.../reference.pdf"
                  type="url"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={addKbDocumentUrl}
                  disabled={!isSupportedDocumentUrl(kbDocumentUrl)}
                  className="gap-1"
                >
                  <Link2 className="h-4 w-4" />
                  Add document URL
                </Button>
              </div>
              <p id="stage-two-kb-url-hint" className="last:mb-0 text-sm text-muted-foreground">
                Use this for public PDF or TXT files that are too large to upload. They are read
                when you press Submit.
              </p>
              <RemovableList items={kbDocumentUrls}>
                {(url) => (
                  <RemovableRow key={url} label={url} onRemove={() => removeKbDocumentUrl(url)} />
                )}
              </RemovableList>
            </div>
          </div>

          <div className="pt-4 border-t border-border space-y-2">
            <Label htmlFor="stage-two-article-url">Article URL</Label>
            <div className="flex flex-col lg:flex-row gap-2">
              <Input
                id="stage-two-article-url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                type="url"
              />
              <Button
                type="button"
                variant="outline"
                onClick={addKbArticleUrl}
                disabled={!sourceUrl.trim().startsWith('http')}
                className="gap-1"
              >
                <Link2 className="h-4 w-4" />
                Add URL
              </Button>
              <Button
                type="button"
                onClick={handleSubmitDraft}
                disabled={
                  submittingDraft ||
                  (kbArticleUrls.length === 0 && !sourceUrl.trim().startsWith('http'))
                }
                className="gap-1"
                aria-describedby="stage-two-submit-hint"
              >
                {submittingDraft ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                {draftReady ? 'Regenerate' : 'Submit'}
              </Button>
            </div>
            <RemovableList title="Articles added" items={kbArticleUrls}>
              {(url) => (
                <RemovableRow key={url} label={url} onRemove={() => removeKbArticleUrl(url)} />
              )}
            </RemovableList>
            <p id="stage-two-submit-hint" className="last:mb-0 text-sm text-muted-foreground">
              Submit has the AI write a title, a summary, a draft of about 3,000 words and both
              image prompts from what you added. Press it again after a change to write them again.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
