import React from 'react';

/**
 * A block of code to read, on the dark surface every command and snippet on
 * the site uses. It scrolls sideways when a line is long, so it takes Tab
 * itself and is named for a screen reader (#2029). A `tall` one, a whole file,
 * keeps to about half the screen and scrolls inside.
 */
export default function CodeSample({ label, code, tall = false }) {
  return (
    <pre
      role="region"
      aria-label={label}
      tabIndex={0}
      className={`m-0 rounded-lg bg-slate-950 p-4 font-mono text-sm leading-6 text-slate-100 ${
        tall ? 'max-h-[60vh] overflow-auto' : 'overflow-x-auto'
      }`}
    >
      <code>{code}</code>
    </pre>
  );
}
