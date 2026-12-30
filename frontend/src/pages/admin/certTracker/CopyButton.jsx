/**
 * A Copy button beside one field (#2436), through the shared clipboard helper: the
 * modern clipboard first, the old way where it is refused, and a sentence
 * when neither worked.
 */
import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';

export default function CopyButton({ label, text }) {
  const [state, setState] = useState('');
  const run = async () => setState((await copyText(text)) ? 'Copied' : 'Select and copy by hand');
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
