/**
 * The Sources tab's "Import .ics" button and what the import answered
 * (#2162). The hidden file input is opened by the button, so the button keeps
 * the toolbar's look; choosing the same file twice still imports it again
 * (the input is cleared after each choice).
 */
import React, { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { CalendarPlus, Loader2 } from 'lucide-react';
import { Dismissible } from './TabParts';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function IcsImportButton({ icsImport, disabled }) {
  const inputRef = useRef(null);
  const onChange = (event) => {
    const [file] = event.target.files || [];
    event.target.value = '';
    icsImport.importFile(file);
  };
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".ics,text/calendar"
        className="hidden"
        aria-label="Calendar file to import"
        data-testid="ics-file-input"
        onChange={onChange}
      />
      <Button
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || icsImport.importing}
        title="Add talks from a calendar file (.ics). Each event becomes an idea, hidden from the public site; importing the same event again updates it."
      >
        {icsImport.importing ? (
          <Loader2 className="h-4 w-4 animate-spin mr-1" />
        ) : (
          <CalendarPlus className="h-4 w-4 mr-1" />
        )}
        Import .ics
      </Button>
    </>
  );
}

export function IcsImportNotices({ icsImport }) {
  const { result, error } = icsImport;
  return (
    <>
      {error && <Dismissible onDismiss={icsImport.dismissError}>{error}</Dismissible>}
      {result && (
        <Dismissible tone="success" onDismiss={icsImport.dismissResult}>
          Calendar import: {plural(result.created ?? 0, 'new talk')} added as ideas (hidden from the
          public site), {plural(result.updated ?? 0, 'talk')} updated
          {result.skipped ? `, ${plural(result.skipped, 'event')} skipped` : ''}.
          {Array.isArray(result.problems) && result.problems.length > 0 && (
            <span className="block text-xs">{result.problems.join(' ')}</span>
          )}
        </Dismissible>
      )}
    </>
  );
}
