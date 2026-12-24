/**
 * Push Published Content — the right column of the Links tab (#577).
 *
 * A live page becomes a Linkie post with its title, its public URL and its
 * cover image. Split out because it is a second, independent way to create the
 * same thing: its own list, its own busy state, and nothing shared with the
 * form beside it except the profile they both write to.
 */
import AdminLink from '@/components/admin/shared/AdminLink';
import { editorHref } from '@/lib/itemLinks';
import { editorTargetId } from '@/pages/admin/livePages/liveItems';
import React from 'react';
import { Button } from '@/components/ui/button';
import { CheckCircle, ExternalLink, Loader2, Send } from 'lucide-react';
import { getLiveUrl, isPosted, pushBlocker } from './linkieView';

/** The Push button's icon: in flight, already linked, or ready to send. */
function PushIcon({ pushing, alreadyLinked }) {
  if (pushing) return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
  if (alreadyLinked) return <CheckCircle className="h-3.5 w-3.5" />;
  return <Send className="h-3.5 w-3.5" />;
}

function PushRow({ item, canWrite, posts, loading, error, profileNotice, pushingId, onPush }) {
  const title = item.Title || item.title || 'Untitled';
  const url = getLiveUrl(item);
  const alreadyLinked = isPosted(posts, url);
  const pushing = pushingId === item.id;
  // One named reason rather than a five-term disjunction, so the disabled
  // button can say why it is disabled (linkieView.pushBlocker).
  // `error` is why the read of the profile's posts failed, if it did: `posts` is
  // then empty without meaning "nothing is posted", so Push stays off until a
  // read succeeds (Refresh on the post list).
  const blocked = pushBlocker({
    url,
    canWrite,
    loading,
    error,
    alreadyLinked,
    pushing,
    profileNotice,
  });

  return (
    <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl border hover:bg-muted/50">
      <div className="flex-1 min-w-0">
        <p className="mb-0 text-sm font-medium truncate" title={title}>
          {/* The title opens the piece in the Editor. */}
          {/* In a new tab: the post form beside this list may hold a post that is typed and not saved yet. */}
          <AdminLink
            to={editorHref(editorTargetId(item))}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-dotted underline-offset-4 hover:decoration-solid"
          >
            {title}
          </AdminLink>
        </p>
        <p className="mb-0 text-xs text-muted-foreground truncate" title={url || undefined}>
          {url || 'No public URL'}
        </p>
      </div>
      {url && (
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" asChild>
          <a href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      )}
      <Button
        size="sm"
        variant={alreadyLinked ? 'outline' : 'default'}
        className="gap-1.5 shrink-0"
        disabled={Boolean(blocked)}
        title={blocked || undefined}
        onClick={() => onPush(item)}
      >
        <PushIcon pushing={pushing} alreadyLinked={alreadyLinked} />
        {alreadyLinked ? 'Linked' : 'Push'}
      </Button>
    </div>
  );
}

export default function PushContent({
  recentContent,
  canWrite,
  pushingId,
  posts,
  loading,
  error = '',
  profileNotice,
  onPush,
}) {
  return (
    <div className="min-w-0 space-y-3">
      <h3 className="text-sm font-semibold">Push Published Content</h3>
      <p className="text-xs text-muted-foreground">
        Add the public URL of a recently published page as a Linkie post.
      </p>
      {recentContent.length === 0 && (
        <p className="text-sm text-muted-foreground py-4 text-center">
          No published content found.
        </p>
      )}
      <div className="space-y-1.5 max-h-[32rem] overflow-y-auto pr-1">
        {recentContent.map((item) => (
          <PushRow
            key={item.id}
            item={item}
            canWrite={canWrite}
            posts={posts}
            loading={loading}
            error={error}
            profileNotice={profileNotice}
            pushingId={pushingId}
            onPush={onPush}
          />
        ))}
      </div>
    </div>
  );
}
