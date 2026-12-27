/**
 * One pasteable command, labelled with the shell it is written for (#681,
 * #676). The `<code>` carries `data-shell` so a test can check that a card or
 * section prints PowerShell first and bash second, and that each line is
 * exactly the command and nothing else — the line holds the command only;
 * explanation lives in prose beside it.
 */
import React from 'react';

export default function CommandLine({ shell, command }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-ink-2">{shell}</span>
      <pre className="overflow-x-auto rounded-lg bg-slate-950 px-4 py-3 text-sm text-slate-100">
        <code data-shell={shell}>{command}</code>
      </pre>
    </div>
  );
}
