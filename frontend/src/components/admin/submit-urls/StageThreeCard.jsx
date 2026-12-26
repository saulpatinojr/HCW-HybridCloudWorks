/**
 * Stage 3: upload or generate the slot images, and the saved gallery.
 *
 * The machinery behind every handler here is in imageStage.js (#635); this is
 * only the markup.
 */
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import { Upload, Loader2, Sparkles, X } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { IMAGE_SLOTS, SLOT_IMAGE_ACCEPT } from './imageStage';
import { navItemById } from '@/config/adminNav';

// The gallery's name and address come from the nav registry, so this card
// calls it what the menu does. It said "AI Image Gallery" here while the menu
// said "Image Gallery" (#2064).
const GALLERY = navItemById('image-gallery');

function renderGalleryContent({ galleryLoading, galleryItems, deleteGalleryItem }) {
  if (galleryLoading) {
    return (
      <p className="last:mb-0 text-xs text-muted-foreground">Loading saved gallery items...</p>
    );
  }

  if (galleryItems.length > 0) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {galleryItems.map((item) => (
          <div key={item.id} className="rounded-xl border border-border p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Badge variant="secondary" className="text-xs">
                {item.slot || 'preview'}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => deleteGalleryItem(item)}
                aria-label={`Delete saved ${item.slot || 'preview'} image`}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <a href={item.imageUrl} target="_blank" rel="noreferrer">
              <img
                src={resolveMediaUrl(item.imageUrl)}
                alt={item.slot || 'Saved gallery image'}
                className="h-32 w-full rounded object-cover"
              />
            </a>
            <p className="last:mb-0 text-xs text-muted-foreground truncate">{item.imageUrl}</p>
          </div>
        ))}
      </div>
    );
  }

  return (
    <p className="last:mb-0 text-xs text-muted-foreground">
      Generate images to save them here for inline review and deletion.
    </p>
  );
}

/** One upload row per slot: pick a file, send it, then tick it to include. */
function SlotUploads({
  slotFiles,
  setSlotFiles,
  uploadSlotImage,
  uploadingSlot,
  slotUrls,
  selectedUploaded,
  setSelectedUploaded,
}) {
  return (
    <>
      {IMAGE_SLOTS.map(({ key, label }) => (
        <div key={key} className="space-y-2">
          <Label htmlFor={`stage-three-${key}`} className="text-xs">
            {label}
          </Label>
          <div className="flex gap-2">
            <Input
              id={`stage-three-${key}`}
              type="file"
              accept={SLOT_IMAGE_ACCEPT}
              onChange={(e) => {
                const nextFile = e.target.files?.[0] || null;
                setSlotFiles((prev) => ({ ...prev, [key]: nextFile }));
                if (nextFile) {
                  uploadSlotImage(key, nextFile);
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => uploadSlotImage(key)}
              disabled={!slotFiles[key] || uploadingSlot === key}
            >
              {uploadingSlot === key ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
            </Button>
          </div>
          {slotUrls[key] && (
            <div className="rounded-md border border-border px-2 py-1">
              <label className="text-xs flex items-center gap-2 min-w-0">
                <input
                  type="checkbox"
                  checked={selectedUploaded[key]}
                  onChange={(e) =>
                    setSelectedUploaded((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                />
                <a
                  href={slotUrls[key]}
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground underline underline-offset-2 truncate"
                >
                  {label} uploaded (select to include)
                </a>
              </label>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

/** The generated images, each selectable and removable. */
function GeneratedSlots({
  generatedSlots,
  generatedImages,
  selectedGenerated,
  setSelectedGenerated,
  removeGeneratedImage,
  generationPromptLogs,
}) {
  return (
    <>
      {generatedSlots.map(({ key, label }) => (
        <div
          key={key}
          className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
        >
          <label className="flex items-center gap-2 min-w-0 flex-1">
            <input
              type="checkbox"
              checked={selectedGenerated[key]}
              onChange={(e) =>
                setSelectedGenerated((prev) => ({ ...prev, [key]: e.target.checked }))
              }
            />
            <a
              href={generatedImages[key]}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-foreground underline underline-offset-2 truncate"
            >
              {label}: {generatedImages[key]}
            </a>
          </label>
          {generationPromptLogs[key]?.slotLabel && (
            <Badge variant="outline" className="text-xs">
              {generationPromptLogs[key].slotLabel}
            </Badge>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => removeGeneratedImage(key)}
            aria-label={`Delete ${label}`}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </>
  );
}

/** What each slot was actually asked for, once anything has been generated. */
function PromptLogs({ generationPromptLogs }) {
  return (
    <>
      {Object.keys(generationPromptLogs).length > 0 && (
        <div className="border-t border-border pt-4 space-y-4">
          <SectionHeading as="h4" title="Generation Prompt Payloads">
            The exact instructions that were sent for each picture the last time it was generated on
            this page.
          </SectionHeading>
          <div className="space-y-4">
            {Object.entries(generationPromptLogs).map(([slot, info]) => (
              <div key={slot} className="space-y-1">
                <Label htmlFor={`stage-three-prompt-log-${slot}`} className="text-xs">
                  {info.slotLabel || slot} · template {info.templateVersion || 'v1'}
                </Label>
                <Textarea
                  id={`stage-three-prompt-log-${slot}`}
                  value={info.prompt || ''}
                  readOnly
                  rows={5}
                  className="text-xs"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** Which slots the generator is asked for. */
function AiImageTargets({ aiTargets, setAiTargets }) {
  return (
    <div>
      <Label className="text-xs">Image Targets</Label>
      <div className="grid grid-cols-2 gap-2 mt-2">
        {IMAGE_SLOTS.map(({ key, label }) => (
          <label key={key} className="text-xs flex items-center gap-2">
            <input
              type="checkbox"
              checked={aiTargets[key]}
              onChange={(e) => setAiTargets((prev) => ({ ...prev, [key]: e.target.checked }))}
            />
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * The saved Prompt Set and Prompt Name assigned to this page.
 *
 * Choosing either saves the assignment immediately — promptStage.js does the
 * writing; this only shows what is chosen and what the last attempt said.
 */
function PromptLibraryPicker({
  promptSets,
  promptNames,
  selectedPromptSet,
  selectedPromptName,
  handleSelectPromptSet,
  handleSelectPromptName,
  promptLibraryLoading,
  promptLibraryStatus,
  promptLibraryError,
}) {
  return (
    <div>
      <Label id="stage-three-prompt-library-label" className="text-xs">
        Prompt Library
      </Label>
      {/* The two pull-downs are one group that names the lines under it, so a
          screen reader reads them with the group. */}
      <div
        role="group"
        aria-labelledby="stage-three-prompt-library-label"
        aria-describedby={
          promptLibraryError
            ? 'stage-three-prompt-library-hint stage-three-prompt-library-error'
            : 'stage-three-prompt-library-hint'
        }
        className="grid grid-cols-1 gap-2 mt-1"
      >
        <select
          aria-label="Prompt set"
          value={selectedPromptSet}
          onChange={(e) => handleSelectPromptSet(e.target.value)}
          disabled={promptLibraryLoading}
          className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
        >
          <option value="">Select Prompt Set...</option>
          {promptSets.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <select
          aria-label="Prompt name"
          value={selectedPromptName}
          onChange={(e) => handleSelectPromptName(e.target.value)}
          disabled={promptLibraryLoading || !selectedPromptSet}
          className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
        >
          <option value="">Select Prompt Name...</option>
          {promptNames.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>
      <p id="stage-three-prompt-library-hint" className="mb-0 mt-1 text-xs text-muted-foreground">
        {promptLibraryLoading
          ? 'Loading prompt library...'
          : promptLibraryStatus || 'Select a saved Prompt Set and Prompt Name for this page.'}
      </p>
      {promptLibraryError && (
        <p id="stage-three-prompt-library-error" className="mb-0 mt-1 text-xs text-destructive">
          {promptLibraryError}
        </p>
      )}
    </div>
  );
}

/**
 * The Generate button and whatever the last run said.
 *
 * Disabled unless there is something to generate AND at least one target: a
 * run with no targets would spin and store nothing.
 */
function GenerateControls({
  handleGenerateImages,
  canGenerateImages,
  generatingImages,
  selectedAiTargets,
  generationStatus,
  generationError,
}) {
  return (
    <>
      <Button
        type="button"
        onClick={handleGenerateImages}
        disabled={!canGenerateImages || generatingImages || selectedAiTargets.length === 0}
        className="gap-1"
        aria-describedby="stage-three-generate-hint"
      >
        {generatingImages ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        Generate
      </Button>
      {/* What pressing Generate does stays beside the button; until #1951
          it was the second sentence under the card's heading. */}
      <p id="stage-three-generate-hint" className="last:mb-0 text-xs text-muted-foreground">
        {`Generated images are saved to the ${GALLERY.label} automatically.`}
      </p>
      {(generationStatus || generationError) && (
        <div className="rounded-md border border-border px-3 py-2 text-xs space-y-1">
          {generationStatus && <p className="last:mb-0">{generationStatus}</p>}
          {generationError && <p className="last:mb-0 text-destructive">{generationError}</p>}
        </div>
      )}
    </>
  );
}

export default function StageThreeCard({
  slotFiles,
  setSlotFiles,
  uploadSlotImage,
  uploadingSlot,
  slotUrls,
  selectedUploaded,
  setSelectedUploaded,
  aiTargets,
  setAiTargets,
  promptSets,
  promptNames,
  selectedPromptSet,
  selectedPromptName,
  handleSelectPromptSet,
  handleSelectPromptName,
  promptLibraryLoading,
  promptLibraryStatus,
  promptLibraryError,
  summaryPrompt,
  setSummaryPrompt,
  detailsPrompt,
  setDetailsPrompt,
  draftReady,
  handleGenerateImages,
  canGenerateImages,
  generatingImages,
  generationStatus,
  generationError,
  selectedAiTargets,
  generatedSlots,
  selectedGenerated,
  setSelectedGenerated,
  generatedImages,
  removeGeneratedImage,
  generationPromptLogs,
  galleryItems,
  galleryLoading,
  galleryRefreshing,
  refreshGalleryItems,
  deleteGalleryItem,
}) {
  return (
    <Card>
      <CardHeading title="Stage 3: Images" titleClassName="text-base">
        Image generation: upload your own pictures, have the site generate them, or both. Then tick
        the ones to include.
      </CardHeading>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-4 rounded-xl border border-border p-4 bg-card/40">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Upload className="h-4 w-4" /> Upload Images
            </h3>
            <SlotUploads
              slotFiles={slotFiles}
              setSlotFiles={setSlotFiles}
              uploadSlotImage={uploadSlotImage}
              uploadingSlot={uploadingSlot}
              slotUrls={slotUrls}
              selectedUploaded={selectedUploaded}
              setSelectedUploaded={setSelectedUploaded}
            />
          </div>

          <div className="space-y-4 rounded-xl border border-border p-4 bg-card/40">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Sparkles className="h-4 w-4" /> AI Image Creation
            </h3>

            <AiImageTargets aiTargets={aiTargets} setAiTargets={setAiTargets} />

            <PromptLibraryPicker
              promptSets={promptSets}
              promptNames={promptNames}
              selectedPromptSet={selectedPromptSet}
              selectedPromptName={selectedPromptName}
              handleSelectPromptSet={handleSelectPromptSet}
              handleSelectPromptName={handleSelectPromptName}
              promptLibraryLoading={promptLibraryLoading}
              promptLibraryStatus={promptLibraryStatus}
              promptLibraryError={promptLibraryError}
            />

            <div>
              <Label htmlFor="stage-three-summary-prompt" className="text-xs">
                Summary Prompt
              </Label>
              <Textarea
                id="stage-three-summary-prompt"
                value={summaryPrompt}
                onChange={(e) => setSummaryPrompt(e.target.value)}
                placeholder="Define environment, scenario, and overall theme..."
                rows={3}
                disabled={!draftReady}
              />
            </div>

            <div>
              <Label htmlFor="stage-three-details-prompt" className="text-xs">
                Details Prompt
              </Label>
              <Textarea
                id="stage-three-details-prompt"
                value={detailsPrompt}
                onChange={(e) => setDetailsPrompt(e.target.value)}
                placeholder="Detailed visual specifics for this article..."
                rows={3}
                disabled={!draftReady}
              />
            </div>

            <GenerateControls
              handleGenerateImages={handleGenerateImages}
              canGenerateImages={canGenerateImages}
              generatingImages={generatingImages}
              selectedAiTargets={selectedAiTargets}
              generationStatus={generationStatus}
              generationError={generationError}
            />
          </div>
        </div>

        <div className="border-t border-border pt-4 space-y-4">
          <h4 className="text-sm font-semibold">Newly Created Images</h4>

          {generatedSlots.length === 0 ? (
            <p className="last:mb-0 text-xs text-muted-foreground">
              Generated image links appear here after clicking Generate.
            </p>
          ) : (
            <div className="space-y-2">
              <GeneratedSlots
                generatedSlots={generatedSlots}
                generatedImages={generatedImages}
                selectedGenerated={selectedGenerated}
                setSelectedGenerated={setSelectedGenerated}
                removeGeneratedImage={removeGeneratedImage}
                generationPromptLogs={generationPromptLogs}
              />
            </div>
          )}
        </div>

        <div className="border-t border-border pt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionHeading as="h4" title={`Saved to ${GALLERY.label}`}>
              The pictures generated on this page since it was opened, as they are saved in the
              image gallery.
            </SectionHeading>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={refreshGalleryItems}>
                {galleryRefreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Refresh'}
              </Button>
              <Button type="button" variant="outline" size="sm" asChild>
                <a href={GALLERY.to} target="_blank" rel="noreferrer">
                  Open {GALLERY.label}
                </a>
              </Button>
            </div>
          </div>

          {renderGalleryContent({ galleryLoading, galleryItems, deleteGalleryItem })}
        </div>

        <PromptLogs generationPromptLogs={generationPromptLogs} />
      </CardContent>
    </Card>
  );
}
