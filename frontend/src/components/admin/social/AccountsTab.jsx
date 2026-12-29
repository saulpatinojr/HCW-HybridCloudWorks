/**
 * Accounts — the connected profiles and what each one's status is (#575).
 *
 * Its own tab rather than a card inside Settings: the Newsletter hub standard
 * gives the audience — here, the profiles a post can go to — a tab of its own,
 * and this is the list an operator checks before composing, not something set
 * once and forgotten.
 *
 * The browser cannot say more about a profile than whether Publer returned it.
 * The key lives in Key Vault and the proxy never sends it back (FINDING-04), so
 * the accounts call is the only evidence this tab has.
 */
import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { CheckCircle, ExternalLink } from 'lucide-react';
import { PLATFORM_META, connectedPlatformIds } from './socialView';
import { PublerAccountsNotice } from './shared';
import usePublerAccounts from './usePublerAccounts';

export default function AccountsTab() {
  const { accounts, status, error, reason } = usePublerAccounts();
  const platformIds = connectedPlatformIds(accounts);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading title="Connected accounts" titleClassName="text-base">
          The social accounts connected to your Publer workspace, the ones a post can go to. Add or
          remove them in Publer: this hub only reads the list.
        </CardHeading>
        <CardContent className="space-y-4">
          {accounts.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {accounts.map((a) => {
                const meta = PLATFORM_META[a.provider?.toLowerCase()] || {};
                const { Icon, color } = meta;
                return (
                  <div
                    key={a.id}
                    className="flex items-center gap-3 p-4 md:p-6 rounded-xl border bg-muted/30"
                  >
                    {Icon && <Icon className={`h-5 w-5 shrink-0 ${color}`} />}
                    <div className="min-w-0">
                      <p
                        className="mb-0 text-sm font-medium truncate"
                        title={a.name || a.social_id}
                      >
                        {a.name || a.social_id}
                      </p>
                      <p className="mb-0 text-sm text-muted-foreground capitalize">{a.provider}</p>
                    </div>
                    <CheckCircle className="h-4 w-4 text-ok ml-auto shrink-0" />
                  </div>
                );
              })}
            </div>
          ) : (
            <PublerAccountsNotice
              status={status}
              error={error}
              reason={reason}
              atConnectionSettings
            />
          )}

          <a
            href="https://app.publer.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
          >
            Manage accounts in Publer <ExternalLink className="h-4 w-4" />
          </a>
        </CardContent>
      </Card>

      {/* Supported platforms reference — only platforms with connected accounts */}
      {platformIds.length > 0 && (
        <Card>
          <CardHeading title="Supported platforms" titleClassName="text-base">
            The networks your connected accounts are on, with how many accounts each has.
          </CardHeading>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {platformIds.map((id) => {
                const { label, Icon, color } = PLATFORM_META[id];
                const count = accounts.filter((a) => a.provider?.toLowerCase() === id).length;
                return (
                  <div
                    key={id}
                    className="flex items-center gap-2 p-4 md:p-6 rounded-xl border bg-muted/30"
                  >
                    <Icon className={`h-4 w-4 ${color}`} />
                    <span className="text-sm font-medium">{label}</span>
                    <Badge variant="secondary" className="ml-auto text-xs">
                      {count}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
