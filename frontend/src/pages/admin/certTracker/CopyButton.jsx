/**
 * A Copy button beside one field, the Session catalog's way (#2436): the
 * modern clipboard first, the old way where it is refused, and a sentence
 * when neither worked.
 */
import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { copyToClipboard } from '../sessionCatalog/copy';

export default function CopyButton({ label, text }) {
  const [state, setState] = useState('');
  const run = async () =>
    setState((await copyToClipboard(text)) ? 'Copied' : 'Select and copy by hand');
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="gap-1"
      onClick={run}
      disabled={!text}
      aria-label={`Copy ${label}`}
    >
      <Copy className="h-4 w-4" aria-hidden="true" />
      <span aria-live="polite">{state || 'Copy'}</span>
    </Button>
  );
}
