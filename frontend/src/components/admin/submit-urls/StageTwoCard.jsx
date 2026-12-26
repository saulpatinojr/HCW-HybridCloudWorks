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
 * Stage 2 drew this three times — for files, document URLs and KB articles —
 * with only the remove handler differing between the last two.
 */
function RemovableRow({ label, subtitle, onRemove }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2 text-xs">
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
      <Label className="text-xs">{title}</Label>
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
        <Label htmlFor="stage-two-framework-urls" className="text-xs">
          Official Framework Source URLs
        </Label>
        <Textarea
          aria-describedby="stage-two-framework-urls-hint"
          id="stage-two-framework-urls"
          value={frameworkSourceUrls}
          onChange={(e) => setFrameworkSourceUrls(e.target.value)}
          placeholder="https://learn.microsoft.com/...&#10;https://docs.aws.amazon.com/..."
          className="min-h-25 text-xs font-mono"
        />
        <p id="stage-two-framework-urls-hint" className="last:mb-0 text-xs text-muted-foreground">
          Firecrawl/AI ingestion metadata source list. One URL per line.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-knowledge-prompt" className="text-xs">
          Knowledge Prompt
        </Label>
        <Textarea
          id="stage-two-knowledge-prompt"
          value={frameworkKnowledgePrompt}
          onChange={(e) => setFrameworkKnowledgePrompt(e.target.value)}
          placeholder="Extract principles, controls, implementation guidance, and measurable outcomes."
          className="min-h-22.5 text-xs"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-diagram-prompt" className="text-xs">
          Diagram Prompt
        </Label>
        <Textarea
          id="stage-two-diagram-prompt"
          value={frameworkDiagramPrompt}
          onChange={(e) => setFrameworkDiagramPrompt(e.target.value)}
          placeholder="Generate node relationships for an interactive framework map."
          className="min-h-22.5 text-xs"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-image-prompt" className="text-xs">
          Image Prompt
        </Label>
        <Textarea
          id="stage-two-image-prompt"
          value={frameworkImagePrompt}
          onChange={(e) => setFrameworkImagePrompt(e.target.value)}
          placeholder="Visual style prompt for framework hero/diagram imagery."
          className="min-h-20 text-xs"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="stage-two-concept-seeds" className="text-xs">
          Concept Seeds
        </Label>
        <Textarea
          id="stage-two-concept-seeds"
          value={frameworkConceptSeeds}
          onChange={(e) => setFrameworkConceptSeeds(e.target.value)}
          placeholder="Security posture&#10;Reliability guardrails&#10;Cost governance"
          className="min-h-20 text-xs"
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
        <div className="rounded-xl border border-border p-4 space-y-4">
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
              <Label htmlFor="stage-two-tailoring-prompt" className="text-xs">
                Optional Tailoring Prompt
              </Label>
              <Textarea
                aria-describedby="stage-two-tailoring-prompt-hint"
                id="stage-two-tailoring-prompt"
                value={draftInstructionPrompt}
                onChange={(e) => setDraftInstructionPrompt(e.target.value)}
                placeholder="Adjust how the AI should generate the draft."
                className="min-h-30 text-xs"
              />
              <p
                id="stage-two-tailoring-prompt-hint"
                className="last:mb-0 text-xs text-muted-foreground"
              >
                Prefilled with the current Stage 2 draft-generation prompt. Edit it to steer the
                generated title, summary, content, and image prompts.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="stage-two-documents" className="text-xs">
                Supporting Documents Upload (PDF or TXT, combined total up to 5)
              </Label>
              <Input
                aria-describedby="stage-two-documents-hint"
                id="stage-two-documents"
                type="file"
                accept=".pdf,.txt,text/plain,application/pdf"
                multiple
                onChange={handleSupportingDocumentUpload}
              />
              <p id="stage-two-documents-hint" className="last:mb-0 text-xs text-muted-foreground">
                Local files stay in memory for this builder session and are sent with the URL on
                submit. Use this as the backup path for private or non-hosted files.
              </p>
            </div>

            <RemovableList title="Files in Memory" items={supportingDocuments}>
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
              <Label htmlFor="stage-two-kb-url" className="text-xs">
                KB Document URLs
              </Label>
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
                  Add Document URL
                </Button>
              </div>
              <p id="stage-two-kb-url-hint" className="last:mb-0 text-xs text-muted-foreground">
                Public PDF/TXT URLs are fetched server-side at submit time. Use this for hosted
                documents larger than the local upload limit.
              </p>
              <RemovableList items={kbDocumentUrls}>
                {(url) => (
                  <RemovableRow key={url} label={url} onRemove={() => removeKbDocumentUrl(url)} />
                )}
              </RemovableList>
            </div>
          </div>

          <div className="pt-4 border-t border-border space-y-2">
            <Label htmlFor="stage-two-article-url" className="text-xs">
              Article URL
            </Label>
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
            <RemovableList title="KB Articles" items={kbArticleUrls}>
              {(url) => (
                <RemovableRow key={url} label={url} onRemove={() => removeKbArticleUrl(url)} />
              )}
            </RemovableList>
            <p id="stage-two-submit-hint" className="last:mb-0 text-xs text-muted-foreground">
              Submit generates AI title, summary, content draft (~3000 words target), and both
              prompts in memory using the added KB articles and optional supporting documents. Use
              it again any time to regenerate with updated URLs, KB articles, files, or prompt.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
