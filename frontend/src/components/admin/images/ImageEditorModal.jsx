import React, { useEffect, useRef, useState } from 'react';
import {
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCcw,
  RotateCw,
  Undo2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import MediaImage from '@/components/shared/MediaImage';
import { postJSON } from '@/lib/api';

export const ASPECT_PRESETS = Object.freeze([
  { key: 'free', label: 'Free', ratio: null },
  { key: '16:9', label: '16:9 Hero', ratio: 16 / 9 },
  { key: '4:3', label: '4:3 Card', ratio: 4 / 3 },
  { key: '1:1', label: '1:1 Square', ratio: 1 },
]);

export const MAX_WIDTH_PRESETS = Object.freeze([
  { value: '', label: 'Original' },
  { value: '1920', label: '1920 px' },
  { value: '1280', label: '1280 px' },
  { value: '800', label: '800 px' },
]);

export const FORMAT_OPTIONS = Object.freeze([
  { value: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp' },
  { value: 'png', label: 'PNG', mime: 'image/png', ext: 'png' },
  { value: 'jpeg', label: 'JPEG', mime: 'image/jpeg', ext: 'jpg' },
]);

/** Visual dimensions after 90°/270° rotation swaps width and height. */
export function orientedDimensions(width, height, rotate) {
  if (!width || !height) return { width: 0, height: 0 };
  return rotate === 90 || rotate === 270 ? { width: height, height: width } : { width, height };
}

/** Largest centered crop rectangle fitting `ratio` inside `width × height`. */
export function computeCropForAspect(width, height, ratio) {
  if (!width || !height || !ratio) return null;
  const current = width / height;
  if (Math.abs(current - ratio) < 0.005) {
    return { left: 0, top: 0, width, height };
  }
  if (current > ratio) {
    const cropW = Math.max(1, Math.round(height * ratio));
    return { left: Math.floor((width - cropW) / 2), top: 0, width: cropW, height };
  }
  const cropH = Math.max(1, Math.round(width / ratio));
  return { left: 0, top: Math.floor((height - cropH) / 2), width, height: cropH };
}

/** Compute final output pixel dimensions after crop + maxWidth resize. */
export function computeOutputDimensions(
  naturalWidth,
  naturalHeight,
  { rotate, aspectKey, maxWidth }
) {
  const oriented = orientedDimensions(naturalWidth, naturalHeight, rotate);
  if (!oriented.width || !oriented.height) return { width: 0, height: 0, crop: null };
  const preset = ASPECT_PRESETS.find((p) => p.key === aspectKey);
  const crop = preset?.ratio
    ? computeCropForAspect(oriented.width, oriented.height, preset.ratio)
    : null;
  const baseW = crop ? crop.width : oriented.width;
  const baseH = crop ? crop.height : oriented.height;
  const cap = maxWidth ? Number(maxWidth) : 0;
  if (cap > 0 && baseW > cap) {
    return {
      width: cap,
      height: Math.max(1, Math.round((baseH * cap) / baseW)),
      crop,
    };
  }
  return { width: baseW, height: baseH, crop };
}

async function renderFileWithCanvas(
  file,
  { rotate, flip, flop, crop, width, height, format, quality }
) {
  const spec = FORMAT_OPTIONS.find((f) => f.value === format) || FORMAT_OPTIONS[0];
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = objectUrl;
    });

    const oriented = orientedDimensions(img.naturalWidth, img.naturalHeight, rotate);
    const stage = document.createElement('canvas');
    stage.width = oriented.width;
    stage.height = oriented.height;
    const sctx = stage.getContext('2d');
    sctx.translate(stage.width / 2, stage.height / 2);
    if (rotate) sctx.rotate((rotate * Math.PI) / 180);
    sctx.scale(flop ? -1 : 1, flip ? -1 : 1);
    sctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    const sx = crop ? crop.left : 0;
    const sy = crop ? crop.top : 0;
    const sw = crop ? crop.width : stage.width;
    const sh = crop ? crop.height : stage.height;
    const out = document.createElement('canvas');
    out.width = width || sw;
    out.height = height || sh;
    out.getContext('2d').drawImage(stage, sx, sy, sw, sh, 0, 0, out.width, out.height);

    const q = format === 'png' ? undefined : quality / 100;
    const blob = await new Promise((resolve) => out.toBlob(resolve, spec.mime, q));
    if (!blob) throw new Error('Browser could not encode the edited image');
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'edited-image';
    return new File([blob], `${baseName}.${spec.ext}`, {
      type: spec.mime,
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function editorTitleSuffix(file, item) {
  if (file) return ` — ${file.name}`;
  if (item?.title) return ` — ${item.title}`;
  return '';
}

function FilePreviewCanvas({ file, previewTransform, onLoaded }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!file || typeof createImageBitmap !== 'function') return undefined;
    let cancelled = false;
    createImageBitmap(file)
      .then((bitmap) => {
        if (!cancelled) {
          onLoaded({ width: bitmap.width, height: bitmap.height });
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext?.('2d');
          if (ctx) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            ctx.drawImage(bitmap, 0, 0);
          }
        }
        bitmap.close?.();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [file, onLoaded]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={file?.name || 'Image preview'}
      style={previewTransform ? { transform: previewTransform } : undefined}
      className="max-h-64 max-w-full object-contain transition-transform"
    />
  );
}

function EditorPreviewPane({ file, itemUrl, alt, previewTransform, output, format, onLoaded }) {
  let content = <p className="text-xs text-muted-foreground">No image loaded</p>;
  if (file) {
    content = (
      <FilePreviewCanvas file={file} previewTransform={previewTransform} onLoaded={onLoaded} />
    );
  } else if (itemUrl) {
    content = (
      <MediaImage
        src={itemUrl}
        alt={alt}
        onLoad={(e) =>
          onLoaded({
            width: e.currentTarget.naturalWidth,
            height: e.currentTarget.naturalHeight,
          })
        }
        style={previewTransform ? { transform: previewTransform } : undefined}
        className="max-h-64 max-w-full object-contain transition-transform"
      />
    );
  }
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border bg-muted/40 p-3 min-h-60 overflow-hidden">
      {content}
      {output.width > 0 && output.height > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Output:{' '}
          <span className="font-mono font-medium text-foreground">
            {output.width} × {output.height} px
          </span>{' '}
          ({format.toUpperCase()})
        </p>
      )}
    </div>
  );
}

function EditorSelect({ id, label, value, onChange, options }) {
  return (
    <div>
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-xs"
      >
        {options.map((opt) => (
          <option key={opt.label} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function EditorControlsPane({
  aspectKey,
  setAspectKey,
  setRotate,
  flop,
  setFlop,
  flip,
  setFlip,
  maxWidth,
  setMaxWidth,
  format,
  setFormat,
  quality,
  setQuality,
  showPropagate,
  propagateToContent,
  setPropagateToContent,
  error,
}) {
  return (
    <div className="space-y-3 text-sm">
      <div>
        <Label className="text-xs">Aspect ratio crop</Label>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {ASPECT_PRESETS.map((preset) => (
            <Button
              key={preset.key}
              type="button"
              size="sm"
              variant={aspectKey === preset.key ? 'default' : 'outline'}
              onClick={() => setAspectKey(preset.key)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      <div>
        <Label className="text-xs">Orientation</Label>
        <div className="mt-1 flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRotate((r) => (r + 270) % 360)}
            aria-label="Rotate 90 degrees left"
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1" /> 90° CCW
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRotate((r) => (r + 90) % 360)}
            aria-label="Rotate 90 degrees right"
          >
            <RotateCw className="h-3.5 w-3.5 mr-1" /> 90° CW
          </Button>
          <Button
            type="button"
            size="sm"
            variant={flop ? 'default' : 'outline'}
            onClick={() => setFlop((v) => !v)}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5 mr-1" /> Flip H
          </Button>
          <Button
            type="button"
            size="sm"
            variant={flip ? 'default' : 'outline'}
            onClick={() => setFlip((v) => !v)}
          >
            <FlipVertical2 className="h-3.5 w-3.5 mr-1" /> Flip V
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <EditorSelect
          id="editor-max-width"
          label="Max width"
          value={maxWidth}
          onChange={setMaxWidth}
          options={MAX_WIDTH_PRESETS}
        />
        <EditorSelect
          id="editor-format"
          label="Format"
          value={format}
          onChange={setFormat}
          options={FORMAT_OPTIONS}
        />
      </div>

      {format !== 'png' && (
        <div>
          <Label htmlFor="editor-quality" className="text-xs">
            Quality: {quality}%
          </Label>
          <input
            id="editor-quality"
            type="range"
            min={50}
            max={100}
            value={quality}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="mt-1 w-full"
          />
        </div>
      )}

      {showPropagate && (
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={propagateToContent}
            onChange={(e) => setPropagateToContent(e.target.checked)}
          />
          Update all articles referencing this image to the new URL
        </label>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/**
 * Interactive image manipulation dialog: aspect-ratio crop, 90° rotate,
 * flip H/V, max-width resize, WebP/PNG/JPEG compression + EXIF stripping.
 *
 * Works both before upload (`file` + `onApplyFile`) and on existing gallery
 * records (`item` + `onTransformed`, calling `POST /api/cms/images/{id}/transform`).
 */
export default function ImageEditorModal({
  open,
  onOpenChange,
  file = null,
  item = null,
  onApplyFile,
  onTransformed,
}) {
  const [aspectKey, setAspectKey] = useState('free');
  const [rotate, setRotate] = useState(0);
  const [flip, setFlip] = useState(false);
  const [flop, setFlop] = useState(false);
  const [maxWidth, setMaxWidth] = useState('');
  const [format, setFormat] = useState('webp');
  const [quality, setQuality] = useState(85);
  const [propagateToContent, setPropagateToContent] = useState(true);
  const [natural, setNatural] = useState({
    width: item?.width || 0,
    height: item?.height || 0,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const itemImageUrl = item?.imageUrl || '';

  const reset = () => {
    setAspectKey('free');
    setRotate(0);
    setFlip(false);
    setFlop(false);
    setMaxWidth('');
    setFormat('webp');
    setQuality(85);
    setError('');
  };

  const output = computeOutputDimensions(natural.width, natural.height, {
    rotate,
    aspectKey,
    maxWidth,
  });

  const handleApply = async () => {
    setSaving(true);
    setError('');
    try {
      if (file) {
        const edited = await renderFileWithCanvas(file, {
          rotate,
          flip,
          flop,
          crop: output.crop,
          width: output.width,
          height: output.height,
          format,
          quality,
        });
        onApplyFile?.(edited);
        onOpenChange(false);
      } else if (item) {
        const payload = {
          collection: item.galleryCollection || 'generated_content_images',
          rotate,
          flip,
          flop,
          format,
          quality,
          propagateToContent,
          ...(output.crop ? { crop: output.crop } : {}),
          ...(maxWidth ? { maxWidth: Number(maxWidth) } : {}),
        };
        const res = await postJSON(`cms/images/${encodeURIComponent(item.id)}/transform`, payload);
        onTransformed?.(res);
        onOpenChange(false);
      }
    } catch (err) {
      setError(err?.message || 'Could not apply image edits.');
    } finally {
      setSaving(false);
    }
  };

  const previewTransform = [
    rotate ? `rotate(${rotate}deg)` : '',
    flop ? 'scaleX(-1)' : '',
    flip ? 'scaleY(-1)' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Crop className="h-4 w-4" aria-hidden="true" />
            Edit image{editorTitleSuffix(file, item)}
          </DialogTitle>
          <DialogDescription>
            Crop, rotate, flip, resize, and optimize. EXIF metadata is stripped automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <EditorPreviewPane
            file={file}
            itemUrl={itemImageUrl}
            alt={file?.name || item?.title || 'Image preview'}
            previewTransform={previewTransform}
            output={output}
            format={format}
            onLoaded={setNatural}
          />
          <EditorControlsPane
            aspectKey={aspectKey}
            setAspectKey={setAspectKey}
            setRotate={setRotate}
            flop={flop}
            setFlop={setFlop}
            flip={flip}
            setFlip={setFlip}
            maxWidth={maxWidth}
            setMaxWidth={setMaxWidth}
            format={format}
            setFormat={setFormat}
            quality={quality}
            setQuality={setQuality}
            showPropagate={Boolean(item && !file)}
            propagateToContent={propagateToContent}
            setPropagateToContent={setPropagateToContent}
            error={error}
          />
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={saving}>
            <Undo2 className="h-3.5 w-3.5 mr-1" /> Reset
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={handleApply} disabled={saving}>
              {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              {file ? 'Apply to upload' : 'Save new version'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
