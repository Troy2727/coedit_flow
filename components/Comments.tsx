'use client';

// The non-suspense hook, which survives a temporary 403 for new invitees (see Editor.tsx).
import { useSelf, useThreads } from '@liveblocks/react';
import { useIsThreadActive } from '@liveblocks/react-lexical';
import { Composer, Thread } from '@liveblocks/react-ui';
import type { ThreadData } from '@liveblocks/client';
import { cn } from '@/lib/utils';
import SuggestionsPanel from './editor/plugins/SuggestionsPanel';

/**
 * A comment thread, highlighted while its anchored text is selected and faded once resolved.
 * Replying needs `canReply`; resolving needs `canResolve`.
 */
function CommentThread({ thread, canReply, canResolve }: { thread: ThreadData; canReply: boolean; canResolve: boolean }) {
  const active = useIsThreadActive(thread.id);
  return (
    <Thread
      thread={thread}
      showComposer={canReply}
      showResolveAction={canResolve}
      data-state={active ? 'active' : undefined}
      className={cn('comment-thread border', active && '!border-blue-500 shadow-md', thread.resolved && 'opacity-40')}
    />
  );
}

/**
 * The right-hand column: pending suggestions, a new-comment box, then every thread.
 * Viewers only read. Commenters can resolve their own threads; editors can resolve any.
 */
export default function Comments({ canResolveSuggestions, canComment, canResolveAny }: {
  canResolveSuggestions: boolean;
  canComment: boolean;
  canResolveAny: boolean;
}) {
  const { threads = [] } = useThreads();
  // Liveblocks knows people by email (see app/api/liveblocks-auth)
  const myId = useSelf((me) => me.id);
  return (
    <aside className="comments-container" aria-label="Comments">
      <SuggestionsPanel canResolve={canResolveSuggestions} />
      {canComment && <Composer className="comment-composer" />}
      {threads.map((thread) => (
        <CommentThread
          key={thread.id}
          thread={thread}
          canReply={canComment}
          canResolve={canResolveAny || (canComment && thread.comments[0]?.userId === myId)}
        />
      ))}
    </aside>
  );
}
