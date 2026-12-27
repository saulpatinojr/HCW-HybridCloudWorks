import React, { useMemo, useState } from 'react';
import {
  Lightbulb,
  CheckCircle2,
  Link2,
  Image,
  BarChart3,
  FileCode2,
  Video,
  Play,
  X,
  Quote,
  Table2,
  ListOrdered,
  Megaphone,
  Workflow,
} from 'lucide-react';
import CodeSample from '@/components/shared/CodeSample';
import MediaImage, { resolveSafeMediaSrc } from '@/components/shared/MediaImage';
import { getModuleLayoutClass, getPictureFrameClass, getYouTubeEmbedUrl } from './moduleLayout';
import {
  CalloutModule,
  ComparisonModule,
  DesignModule,
  PullQuoteModule,
  StatBoardModule,
  TimelineModule,
} from './RichModules';

export {
  CalloutModule,
  ComparisonModule,
  DesignModule,
  PullQuoteModule,
  StatBoardModule,
  TimelineModule,
};

export const SPACER_STYLE_OPTIONS = [
  { key: 'gradient', label: 'Gradient Bar' },
  { key: 'solid', label: 'Solid Bar' },
  { key: 'dots', label: 'Dotted Rule' },
  { key: 'double', label: 'Double Line' },
  { key: 'glow', label: 'Glow Pulse' },
  { key: 'accent', label: 'Accent Split' },
];

/**
 * Inline Module Components
 * Used in both the blog detail display and editor preview
 * Each module can be left/right aligned and has custom styling
 */

// Module type configuration
export const MODULE_TYPES = {
  fact: {
    label: 'Fact',
    icon: Lightbulb,
    color: 'bg-soft border-transparent text-on-soft',
    accentColor: 'text-on-soft',
  },
  recommendation: {
    label: 'Recommendation',
    icon: CheckCircle2,
    color: 'bg-ok-soft border-transparent text-ok',
    accentColor: 'text-ok',
  },
  links: {
    label: 'Links',
    icon: Link2,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  picture: {
    label: 'Image',
    icon: Image,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  spacer: {
    label: 'Spacer',
    icon: BarChart3,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  text: {
    label: 'Text Frame',
    icon: BarChart3,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  code: {
    label: 'Code',
    icon: FileCode2,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  video: {
    label: 'Video',
    icon: Video,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  design: {
    label: 'Diagram',
    icon: Workflow,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  pull_quote: {
    label: 'Pull Quote',
    icon: Quote,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  stat_board: {
    label: 'Stat Board',
    icon: BarChart3,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  comparison: {
    label: 'Comparison',
    icon: Table2,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  timeline: {
    label: 'Timeline',
    icon: ListOrdered,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
  callout: {
    label: 'Callout',
    icon: Megaphone,
    color: 'bg-low border-transparent',
    accentColor: 'text-ink',
  },
};

/**
 * The edit and delete buttons of the original modules (fact, tip, links,
 * picture, frame, code, video). Shown only in the editor, when a handler is
 * passed. The rich modules use their own ModuleActions (RichModules.jsx).
 */
function LegacyModuleActions({ onEdit, onDelete, className = 'flex gap-1' }) {
  if (!onEdit && !onDelete) return null;
  return (
    <div className={className}>
      {onEdit && (
        <button onClick={onEdit} className="touch-target p-1 text-sm text-ink-2 hover:text-link">
          ✎
        </button>
      )}
      {onDelete && (
        <button onClick={onDelete} className="touch-target p-1 text-sm text-ink-2 hover:text-bad">
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

/** The icon and capitalised name at the top of an original module. */
function ModuleTitle({ Icon, typeKey, children }) {
  const { accentColor } = MODULE_TYPES[typeKey];
  return (
    <div className="flex items-center gap-2">
      <Icon aria-hidden="true" className={`size-5 ${accentColor}`} />
      <span className={`font-semibold ${accentColor}`}>{children}</span>
    </div>
  );
}

/** The shared body of the fact and recommendation modules. */
function HighlightModule({ typeKey, Icon, title, content, align, onEdit, onDelete }) {
  return (
    <div className="my-4 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align)}>
        <div className={`border rounded-lg p-6 ${MODULE_TYPES[typeKey].color} space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <ModuleTitle Icon={Icon} typeKey={typeKey}>
              {title}
            </ModuleTitle>
            <LegacyModuleActions onEdit={onEdit} onDelete={onDelete} />
          </div>
          <p className="m-0">{content}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * FactModule - Highlights important facts/insights
 */
export function FactModule({ content, align = 'left', onEdit = null, onDelete = null }) {
  return (
    <HighlightModule
      typeKey="fact"
      Icon={Lightbulb}
      title="Fact"
      content={content}
      align={align}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  );
}

/**
 * RecommendationModule - Highlights recommendations/best practices
 */
export function RecommendationModule({ content, align = 'left', onEdit = null, onDelete = null }) {
  return (
    <HighlightModule
      typeKey="recommendation"
      Icon={CheckCircle2}
      title="Recommendation"
      content={content}
      align={align}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  );
}

/**
 * LinksModule - Grouped related links
 */
export function LinksModule({ links = [], align = 'left', onEdit = null, onDelete = null }) {
  const linksList = Array.isArray(links) ? links.filter(Boolean) : [];
  return (
    <div className="my-4 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align)}>
        <div className={`border rounded-lg p-6 ${MODULE_TYPES.links.color} space-y-2`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <ModuleTitle Icon={Link2} typeKey="links">
              Links
            </ModuleTitle>
            <LegacyModuleActions onEdit={onEdit} onDelete={onDelete} />
          </div>
          <ul className="space-y-1">
            {linksList.map((link, i) => (
              <li key={i}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link underline"
                >
                  {link.title || link.url}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * PictureModule - Embedded image with caption. A picture whose file is gone is left out for a
 * reader, with its frame when it has no caption, and marked "Missing file" in the editor.
 */
export function PictureModule({
  imageUrl,
  caption = '',
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
}) {
  const [failedUrl, setFailedUrl] = useState(null);
  const isEditing = Boolean(onEdit || onDelete);
  const isGone = !resolveSafeMediaSrc(imageUrl) || failedUrl === imageUrl;
  if (isGone && !caption && !isEditing) return null;

  return (
    <div className="my-4 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align, paired)}>
        <div
          className={`overflow-hidden rounded-lg border ${MODULE_TYPES.picture.color} ${getPictureFrameClass(align, paired)}`}
        >
          {imageUrl && (isEditing || !isGone) && (
            <div className="flex justify-center bg-mid">
              <MediaImage
                src={imageUrl}
                alt={caption || 'Module image'}
                className={isGone ? 'min-h-24 w-full' : 'block h-auto w-full object-contain'}
                onError={() => setFailedUrl(imageUrl)}
                showMissingBadge
              />
            </div>
          )}
          <div className="space-y-2 p-4">
            {caption && <p className="m-0 text-sm text-ink-2">{caption}</p>}
            <LegacyModuleActions onEdit={onEdit} onDelete={onDelete} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * SpacerModule - Visual spacer/divider
 */
export function SpacerModule({ style = 'gradient', height = 'h-1' }) {
  const spacerStyles = {
    gradient: 'bg-tone',
    solid: 'bg-tone',
    dots: 'border-t-2 border-dotted border-tone',
    double: 'border-y border-tone h-2 bg-transparent rounded-none',
    glow: 'bg-primary/60',
    accent: 'w-24 bg-primary',
  };

  return (
    <div className="w-full my-8">
      <div className={`${spacerStyles[style] || spacerStyles.gradient} ${height} rounded-full`} />
    </div>
  );
}

export function TextFrameModule({
  content,
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
}) {
  return (
    <div className="my-4 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align, paired)}>
        <div className={`relative border rounded-lg p-6 ${MODULE_TYPES.text.color}`}>
          <LegacyModuleActions
            onEdit={onEdit}
            onDelete={onDelete}
            className="absolute right-2 top-2 flex gap-1"
          />
          <p className="m-0 whitespace-pre-wrap text-ink-2">{content}</p>
        </div>
      </div>
    </div>
  );
}

export function CodeModule({
  content,
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
}) {
  return (
    <div className="my-4 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align, paired)}>
        <div className={`relative border rounded-lg p-6 ${MODULE_TYPES.code.color}`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <ModuleTitle Icon={FileCode2} typeKey="code">
              Code
            </ModuleTitle>
            <LegacyModuleActions onEdit={onEdit} onDelete={onDelete} />
          </div>
          <CodeSample label="Code" code={content || ''} />
        </div>
      </div>
    </div>
  );
}

export function VideoModule({
  videoUrl,
  caption = '',
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
}) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const embedBaseUrl = useMemo(() => getYouTubeEmbedUrl(videoUrl), [videoUrl]);
  const embedUrl = embedBaseUrl ? `${embedBaseUrl}?autoplay=1&rel=0&modestbranding=1` : '';

  return (
    <div className="my-4 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align, paired)}>
        <div
          className={`relative overflow-hidden rounded-lg border ${MODULE_TYPES.video.color} ${getPictureFrameClass(align, paired)}`}
        >
          <div className={isExpanded ? 'mx-auto w-[50vw] min-w-[320px] max-w-full' : 'w-full'}>
            <div className="relative aspect-video w-full bg-slate-950">
              {isPlaying && embedUrl ? (
                <iframe
                  src={embedUrl}
                  title={caption || 'Embedded YouTube video'}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  onDoubleClick={() => setIsExpanded((prev) => !prev)}
                />
              ) : (
                <button
                  type="button"
                  className="touch-target relative h-full w-full cursor-pointer"
                  onClick={() => setIsPlaying(true)}
                  onDoubleClick={() => {
                    setIsPlaying(true);
                    setIsExpanded((prev) => !prev);
                  }}
                >
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="inline-flex items-center gap-2 min-h-12 rounded-btn bg-white px-6 font-semibold text-slate-900">
                      <Play className="h-4 w-4 fill-current" />
                      Click to play
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 p-4">
            {caption && <p className="m-0 text-sm text-ink-2">{caption}</p>}
            {!embedBaseUrl && (
              <p className="m-0 text-sm text-bad">
                Invalid YouTube URL. Use `youtube.com/watch?v=...` or `youtu.be/...`.
              </p>
            )}
            <p className="m-0 text-sm text-ink-2">Double-click video to toggle 50% screen mode.</p>
            <LegacyModuleActions onEdit={onEdit} onDelete={onDelete} />
          </div>
        </div>
      </div>
    </div>
  );
}

// How each module type is drawn from its parsed data. `p` carries the
// layout and editor props: align, paired, onEdit and onDelete.
const MODULE_RENDERERS = {
  fact: (d, p) => (
    <FactModule content={d.content} align={p.align} onEdit={p.onEdit} onDelete={p.onDelete} />
  ),
  recommendation: (d, p) => (
    <RecommendationModule
      content={d.content}
      align={p.align}
      onEdit={p.onEdit}
      onDelete={p.onDelete}
    />
  ),
  links: (d, p) => (
    <LinksModule links={d.links} align={p.align} onEdit={p.onEdit} onDelete={p.onDelete} />
  ),
  picture: (d, p) => <PictureModule imageUrl={d.imageUrl} caption={d.caption} {...p} />,
  spacer: (d) => <SpacerModule style={d.style} height={d.height} />,
  video: (d, p) => <VideoModule videoUrl={d.videoUrl} caption={d.caption} {...p} />,
  text: (d, p) => <TextFrameModule content={d.content} {...p} />,
  code: (d, p) => <CodeModule content={d.content} {...p} />,
  // The Phase 4 rich types (RichModules.jsx).
  design: (d, p) => <DesignModule content={d.content} onEdit={p.onEdit} onDelete={p.onDelete} />,
  pull_quote: (d, p) => <PullQuoteModule text={d.text} attribution={d.attribution} {...p} />,
  stat_board: (d, p) => <StatBoardModule stats={d.stats} onEdit={p.onEdit} onDelete={p.onDelete} />,
  comparison: (d, p) => (
    <ComparisonModule columns={d.columns} rows={d.rows} onEdit={p.onEdit} onDelete={p.onDelete} />
  ),
  timeline: (d, p) => <TimelineModule steps={d.steps} onEdit={p.onEdit} onDelete={p.onDelete} />,
  callout: (d, p) => <CalloutModule eyebrow={d.eyebrow} title={d.title} body={d.body} {...p} />,
};

/**
 * ModuleContainer - Display module with inline text wrapping
 * Used to render a single module from parsed data
 */
export function ModuleContainer({
  type,
  data,
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
  ...inlineData
}) {
  const moduleData = data || inlineData || {};
  if (!Object.hasOwn(MODULE_RENDERERS, type)) return null;
  return MODULE_RENDERERS[type](moduleData, { align, paired, onEdit, onDelete });
}
