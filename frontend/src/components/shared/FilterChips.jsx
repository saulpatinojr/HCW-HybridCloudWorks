import React from 'react';
import { cn } from '@/lib/utils';

/**
 * A row of choices that narrows a list. One button is on at a time and says so
 * to a screen reader. The buttons wrap; they never scroll out of sight.
 *
 * @param {object} props
 * @param {string} props.label - What is being chosen, for a screen reader.
 * @param {Array<string|{value: string, label: string}>} props.options
 * @param {string} props.value - The choice that is on.
 * @param {(value: string) => void} props.onChange
 * @param {string} [props.className]
 */
export default function FilterChips({ label, options, value, onChange, className }) {
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {options.map((option) => {
        const { value: key, label: text } =
          typeof option === 'string' ? { value: option, label: option } : option;
        const on = key === value;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(key)}
            className={cn(
              'min-h-11 rounded-btn border px-4 text-base font-semibold transition-colors',
              on
                ? 'border-transparent bg-soft text-on-soft'
                : 'border-border bg-card text-ink hover:bg-mid'
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}
