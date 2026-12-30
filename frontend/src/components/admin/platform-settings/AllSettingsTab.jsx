/**
 * All settings — the index of every setting document the platform reads,
 * where it is stored, where it is edited and who reads it (ADR 0033 §1
 * Platform: settings were split across `admin_config`, `admin_settings` and
 * `cms/config/*` with no one place that listed them).
 *
 * This tab moves nothing. Each setting stays where it is edited — the Audio
 * tab, the Newsletter hub, AI engine, Integrations — because that is where the
 * thing it configures is seen working. What was missing was the map, so a
 * reader could find a setting without knowing which hub had grown it. The
 * rows are data (SETTINGS_INDEX), so the test can hold that every row links
 * to a real admin route.
 */

import React from 'react';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { ArrowUpRight, ListTree } from 'lucide-react';
import { SETTINGS_INDEX } from './settingsIndex';

// The rows are data in a file of their own, so the search box (the command
// palette) can read them without loading this card. Passed on from here, so
// code that read them from this file still does.
export { SETTINGS_INDEX };

export default function AllSettingsTab() {
  return (
    <Card>
      <CardHeading icon={ListTree} title="All settings">
        Every document the platform reads as configuration, where it lives and where it is edited.
        Settings stay where the thing they configure is seen working; this is the map. Rows marked
        History land in the Change history tab when saved.
      </CardHeading>
      <CardContent className="pt-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              Every platform setting, where it is stored and edited
            </caption>
            <thead className="border-b border-border text-sm text-muted-foreground">
              <tr>
                <th scope="col" className="py-3 pr-4 font-semibold">
                  Setting
                </th>
                <th scope="col" className="py-3 pr-4 font-semibold">
                  Stored at
                </th>
                <th scope="col" className="py-3 pr-4 font-semibold">
                  Edited in
                </th>
                <th scope="col" className="py-3 font-semibold">
                  Read by
                </th>
              </tr>
            </thead>
            <tbody>
              {SETTINGS_INDEX.map((row) => (
                <tr key={row.id} className="border-b border-border/60 align-top last:border-0">
                  <td className="py-3 pr-4">
                    <span className="font-medium">{row.label}</span>
                    {row.history ? (
                      <span className="ml-2 rounded-full border border-border px-2 text-xs text-muted-foreground">
                        History
                      </span>
                    ) : null}
                    {/* Under the setting's name, not in a last column: on a
                        360-wide phone a last column sat about 300 px past
                        the screen, behind a sideways scroll (#2054, item 10). */}
                    <Link
                      to={row.href}
                      className="mt-1 flex w-fit items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline"
                      aria-label={`Open ${row.label}`}
                    >
                      Open <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                    {row.storedAt}
                  </td>
                  <td className="py-3 pr-4 text-sm">{row.editedIn}</td>
                  <td className="py-3 text-sm text-muted-foreground">{row.readBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
