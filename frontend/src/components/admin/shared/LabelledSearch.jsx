/**
 * A search box with its label above it and a magnifying glass inside it.
 *
 * The filter rows of several admin Pages draw exactly this, so it is written
 * once: the label is tied to the box by `id`, which is what names the box for
 * a screen reader (#1958). The grey example text inside the box is only an
 * example and is never the box's name.
 */
import React from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * @param {object} props
 * @param {string} props.id            The box's id; the label points at it.
 * @param {string} props.label         The visible label, and so the box's name.
 * @param {string} [props.placeholder] Grey example text shown while the box is empty.
 * @param {string} props.value         What the box holds.
 * @param {(text: string) => void} props.onChange Called with the new text.
 * @param {string} [props.className]   Classes for the wrapper (its width in the row).
 */
export default function LabelledSearch({
  id,
  label,
  placeholder,
  value,
  onChange,
  className = 'flex-1 min-w-40',
}) {
  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative mt-1">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
        <Input
          id={id}
          className="pl-12"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}
