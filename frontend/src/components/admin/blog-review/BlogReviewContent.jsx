/**
 * The blog review board's content column (ADR 0033, PR #841): cover, source
 * URL, summary, key topics with the address topic (#1628), image slots, the
 * publish image manager and the two markdown panes, plus the full-screen
 * image overlay.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardSize, CardTitle, CardContent } from '@/components/ui/card';
import BlogArticleBody from '@/components/templates/BlogArticleBody';
import PreviewGuard from '@/components/admin/shared/PreviewGuard';
import CardHeading from '@/components/admin/shared/CardHeading';
import {
  ExternalLink,
  Newspaper,
  Loader2,
  Eye,
  Wand2,
  ChevronUp,
  ChevronDown,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { ImageOrderManager } from '@/components/admin/ImageOrderManager';
import { ImageGalleryPicker } from '@/components/admin/ImageGalleryPicker';
import MediaImage from '@/components/shared/MediaImage';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { safeUrl } from '@/lib/safeUrl';
import ArticleTopicSelect from '@/components/admin/shared/ArticleTopicSelect';
import {
  describeImageSlot,
  hasPublishedAddress,
  PUBLISHED_ADDRESS_HINT,
  truncate,
} from './blogReviewModel';

/** An outbound link whose text is cut at `maxLength` characters. */
export function ExternalAnchor({ href, maxLength }) {
  return (
    <a
      href={safeUrl(href)}
      target="_blank"
      rel="noopener noreferrer"
      className="text-sm text-foreground underline underline-offset-2 inline-flex items-center gap-1 break-all"
    >
      {truncate(href, maxLength)}
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}

function SourceUrlCard({ sourceUrl }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-2">Source URL</p>
        {sourceUrl ? (
          <ExternalAnchor href={sourceUrl} maxLength={80} />
        ) : (
          <span className="text-sm text-muted-foreground">No source URL available.</span>
        )}
      </CardContent>
    </Card>
  );
}

/** A card header that toggles its body, with the open/closed icon pair the card chose. */
export function CollapsibleHeader({
  icon: Icon,
  title,
  titleClassName,
  expanded,
  onToggle,
  openIcon: OpenIcon,
  closedIcon: ClosedIcon,
  trailing,
  controls,
}) {
  const Indicator = expanded ? OpenIcon : ClosedIcon;
  const indicator = <Indicator className="h-4 w-4 text-muted-foreground" />;
  return (
    // The heading holds a real button (the accordion pattern), so the card
    // opens from the keyboard as well as the mouse; its after: layer covers
    // the whole header, so a click anywhere on it still toggles.
    <CardHeader className="relative hover:bg-muted/50 transition-colors flex flex-row items-center justify-between">
      <CardTitle className={titleClassName}>
        <button
          type="button"
          aria-expanded={expanded}
          // Named only while the panel is drawn, so it never points at nothing.
          aria-controls={expanded ? controls : undefined}
          onClick={onToggle}
          className="flex items-center gap-2 rounded-sm text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon className="h-4 w-4" aria-hidden="true" /> {title}
        </button>
      </CardTitle>
      {trailing ? (
        <div className="flex items-center gap-2">
          {trailing}
          {indicator}
        </div>
      ) : (
        indicator
      )}
    </CardHeader>
  );
}

function SummaryCard({ summary, expanded, onToggle }) {
  const panelId = React.useId();
  return (
    <Card>
      <CollapsibleHeader
        icon={Newspaper}
        title="Summary"
        titleClassName="text-base"
        expanded={expanded}
        onToggle={onToggle}
        openIcon={ChevronUp}
        closedIcon={ChevronDown}
        controls={panelId}
      />
      {expanded && (
        <CardContent id={panelId} className="pt-0 pb-4">
          <p className="mb-0 text-sm leading-relaxed text-foreground/90">{summary}</p>
        </CardContent>
      )}
    </Card>
  );
}

function KeyTopicsCard({
  keyTopics,
  newTopic,
  onNewTopicChange,
  onAdd,
  onRemove,
  addressTopic,
  onAddressTopicChange,
  addressFixed = false,
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-2">Key Topics</p>
        <div className="flex flex-wrap gap-1 mb-2">
          {keyTopics.map((topic) => (
            <Badge
              key={topic}
              variant="secondary"
              className="text-xs cursor-pointer"
              onClick={() => onRemove(topic)}
            >
              {topic}
            </Badge>
          ))}
        </div>
        <input
          type="text"
          value={newTopic}
          onChange={(e) => onNewTopicChange(e.target.value)}
          onKeyDown={onAdd}
          aria-label="Add a key topic"
          placeholder="Add topic and press Enter"
          className="w-full px-3 py-2 text-sm border border-input rounded-md bg-background"
        />
        {onAddressTopicChange && (
          <ArticleTopicSelect
            value={addressTopic}
            onChange={onAddressTopicChange}
            disabled={addressFixed}
            hint={addressFixed ? PUBLISHED_ADDRESS_HINT : undefined}
            className="mt-4"
          />
        )}
      </CardContent>
    </Card>
  );
}

function ImageSlotButton({ slot, index, onExpand }) {
  const { url, label } = slot;
  return (
    <button
      type="button"
      onClick={() => url && onExpand(url)}
      className="aspect-video rounded-md border bg-muted/30 overflow-hidden relative"
      disabled={!url}
      aria-label={url ? `View ${label} full screen` : `${label} not yet generated`}
    >
      {url ? (
        <img
          src={safeUrl(resolveMediaUrl(url))}
          alt={`${label} thumbnail`}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="h-full w-full flex flex-col items-center justify-center gap-1 px-2 text-center">
          <span className="text-xs font-medium text-foreground/80">{label}</span>
          <span className="text-xs text-muted-foreground line-clamp-4">
            {describeImageSlot(slot)}
          </span>
        </div>
      )}
      <span className="absolute left-2 top-2 rounded bg-foreground/80 px-2 py-0.5 text-xs font-medium text-background">
        {index + 1}
      </span>
    </button>
  );
}

function CoverStatusLines({ blog, isCoverGenerating }) {
  if (isCoverGenerating) {
    return (
      <p className="last:mb-0 text-xs text-muted-foreground">
        Hero cover regeneration is running. The new image will replace the Hero Cover slot when
        ready.
      </p>
    );
  }
  return (
    <>
      {blog.altCoverImageGeneratedAt && (
        <p className="last:mb-0 text-xs text-ok">
          Latest AI cover is available in the Hero Cover slot.
        </p>
      )}
      {blog.altCoverImageError && (
        <p className="last:mb-0 text-xs text-destructive">
          AI cover generation failed: {blog.altCoverImageError}
        </p>
      )}
    </>
  );
}

function ImageSlotsCard({ blog, slots, isCoverGenerating, onExpand }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-2">Images</p>
        <div className="grid grid-cols-2 gap-2">
          {slots.map((slot, index) => (
            <ImageSlotButton key={slot.key} slot={slot} index={index} onExpand={onExpand} />
          ))}
        </div>
        <div className="mt-2 space-y-1">
          <CoverStatusLines blog={blog} isCoverGenerating={isCoverGenerating} />
        </div>
      </CardContent>
    </Card>
  );
}

function ImageManagerCard({ images, provider, saving, actions }) {
  return (
    <Card>
      <CardHeading title="Publish Image Manager" titleClassName="text-sm" />
      <CardContent className="space-y-3">
        <ImageOrderManager
          images={images}
          onChange={actions.handleReviewImageReorder}
          onRemove={actions.handleRemoveReviewImage}
          description="Drag to set the final image order before sending to Editor or Publish."
          emptyMessage="No images are attached to this content yet."
        />
        <ImageGalleryPicker
          provider={provider}
          title="From Image Gallery"
          onSelect={actions.handleAttachReviewImage}
        />
        <Button
          onClick={actions.handleSaveReviewImages}
          variant="outline"
          size="sm"
          className="w-full"
          disabled={saving}
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Saving Image Order...
            </>
          ) : (
            'Save Image Order'
          )}
        </Button>
      </CardContent>
    </Card>
  );
}

/** A collapsible markdown pane with a character-count badge; `empty` renders when there is no body. */
function MarkdownCard({ icon, title, body, expanded, onToggle, contentClassName = '', empty }) {
  const panelId = React.useId();
  const badge = (
    <Badge variant="outline" className="text-xs font-normal">
      {body ? `${body.length} chars` : 'Empty'}
    </Badge>
  );
  return (
    <Card>
      <CollapsibleHeader
        icon={icon}
        title={title}
        titleClassName="text-sm"
        expanded={expanded}
        onToggle={onToggle}
        openIcon={Minimize2}
        closedIcon={Maximize2}
        trailing={badge}
        controls={panelId}
      />
      {expanded && (
        <CardContent id={panelId} className={`border-t pt-4 ${contentClassName}`.trim()}>
          {body ? (
            // The public page's own view, so content blocks show as readers will
            // see them and a code sample is never read as a link.
            <PreviewGuard body={body}>
              <CardSize size="site">
                <BlogArticleBody body={body} />
              </CardSize>
            </PreviewGuard>
          ) : (
            empty
          )}
        </CardContent>
      )}
    </Card>
  );
}

function GenerateNowEmpty({ onGenerate }) {
  return (
    <div className="flex flex-col gap-2 items-center justify-center p-8 text-center bg-muted/20 rounded-lg">
      <p className="mb-0 text-muted-foreground italic text-sm">No AI generated content yet.</p>
      <Button variant="outline" size="sm" onClick={onGenerate}>
        <Wand2 className="h-3 w-3 mr-2" /> Generate Now
      </Button>
    </div>
  );
}

export function ExpandedImageOverlay({ url, onClose }) {
  if (!url) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-scrim flex items-center justify-center p-4"
      onClick={onClose}
      aria-hidden="true"
    >
      <img
        src={safeUrl(resolveMediaUrl(url))}
        alt=""
        className="max-h-[90vh] max-w-[90vw] rounded-lg"
      />
    </div>
  );
}

export function BlogReviewContent({
  blog,
  view,
  state,
  patch,
  toggle,
  imageSlots,
  isCoverGenerating,
  topics,
  images,
  onTriggerInspect,
}) {
  return (
    <div className="lg:col-span-2 space-y-4">
      {view.coverUrl && (
        <MediaImage
          src={view.coverUrl}
          alt=""
          className="w-full rounded-lg max-h-80 object-cover shadow-sm"
          showMissingBadge
        />
      )}

      <SourceUrlCard sourceUrl={view.sourceUrl} />

      {view.summary && (
        <SummaryCard
          summary={view.summary}
          expanded={state.summaryExpanded}
          onToggle={() => toggle('summaryExpanded')}
        />
      )}

      {/* AI Metadata: Topics + Images */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <KeyTopicsCard
          keyTopics={state.keyTopics}
          newTopic={state.newTopic}
          onNewTopicChange={(value) => patch({ newTopic: value })}
          onAdd={topics.handleAddTopic}
          onRemove={topics.handleRemoveTopic}
          addressTopic={state.topic}
          onAddressTopicChange={topics.handleSelectAddressTopic}
          addressFixed={hasPublishedAddress(blog)}
        />
        <ImageSlotsCard
          blog={blog}
          slots={imageSlots}
          isCoverGenerating={isCoverGenerating}
          onExpand={(url) => patch({ expandedImage: url })}
        />
      </div>

      <ImageManagerCard
        images={state.reviewImages}
        provider={view.selectedProvider}
        saving={state.savingImages}
        actions={images}
      />

      <MarkdownCard
        icon={Wand2}
        title="AI Generated Content"
        body={blog.postContent}
        expanded={state.aiExpanded}
        onToggle={() => toggle('aiExpanded')}
        empty={<GenerateNowEmpty onGenerate={onTriggerInspect} />}
      />

      <MarkdownCard
        icon={Eye}
        title="Original Content"
        body={view.content}
        expanded={state.originalExpanded}
        onToggle={() => toggle('originalExpanded')}
        contentClassName="max-h-150 overflow-y-auto"
        empty={<p className="text-muted-foreground italic">No content available.</p>}
      />
    </div>
  );
}
