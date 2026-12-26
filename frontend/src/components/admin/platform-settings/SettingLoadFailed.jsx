/**
 * A setting that could not be read. The website can be live before the server
 * that knows the setting: that server answers 404 (or 400), and trying again
 * cannot help, so what is missing is said and no Retry is offered.
 */
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

const isMissing = ({ errorStatus }) => errorStatus === 404 || errorStatus === 400;

/** @param {{ setting: object, name: string, missing: string }} props useSetting(), its name, and what an older server means */
export default function SettingLoadFailed({ setting, name, missing }) {
  if (isMissing(setting)) {
    return <p className="last:mb-0 text-sm text-muted-foreground">{missing}</p>;
  }
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
    >
      <span>
        {name}: {setting.error}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={setting.reload}>
        <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden="true" /> Retry
      </Button>
    </div>
  );
}
