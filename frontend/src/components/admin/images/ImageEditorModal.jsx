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
import { imageChangeFailure } from './imageChangeFailure';
import {
  ASPECT_PRESETS,
  FORMAT_OPTIONS,
  MAX_WIDTH_PRESETS,
  UPRIGHT,
  computeCropForAspect,
  computeOutputDimensions,
  orientedDimensions,
  renderFileWithCanvas,
} from './imageEditorModel';

export {
  ASPECT_PRESETS,
  FORMAT_OPTIONS,
  MAX_WIDTH_PRESETS,
  computeCropForAspect,
  computeOutputDimensions,
  orientedDimensions,
};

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
    createImageBitmap(file, UPRIGHT)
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
    <div className="flex flex-col items-center justify-center rounded-xl border bg-muted/40 p-3 min-h-60 overflow-hidden">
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
    // Back to its default too, or a save after Reset would leave the pages
    // that use the image on the old file without saying so.
    setPropagateToContent(true);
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
      setError(imageChangeFailure(err, 'Could not apply image edits.'));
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
