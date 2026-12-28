import React from 'react';
import { XCircle } from 'lucide-react';
import { toneClasses } from '@/lib/status';

/**
 * Something failed: the note could not be saved, the workspace could not be
 * read, or a question got no answer. A red box with a crossed circle and the
 * sentence, so the failure is not told by a thin coloured edge alone.
 */
export default function ErrorNote({ children }) {
  return (
    <p
      role="alert"
      className={`flex items-start gap-2 rounded-xl border p-4 md:p-6 text-sm ${toneClasses('bad').box}`}
    >
      <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
