import { useRoom, useSelf } from '@liveblocks/react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const RETRY_EVERY_MS = 5_000;

/**
 * Whether the live connection may write and comment yet. After a role change, Liveblocks' realtime
 * servers can take up to about a minute to see it. Until then the connection is read-only and
 * whatever is typed is silently never sent, so this reconnects until the role's access is there:
 * writing for editors, commenting for commenters. Viewers never wait.
 */
export function useWriteAccess(role: UserType) {
  const room = useRoom();
  const router = useRouter();
  // Null until connected, and the document isn't on screen before that
  const canWrite = useSelf((me) => me.canWrite) ?? true;
  const canComment = useSelf((me) => me.canComment) ?? true;
  const waiting = (role === 'editor' && !canWrite) || (role === 'commenter' && !canComment);

  useEffect(() => {
    if (!waiting) return;

    // Maybe their role was lowered while the document was open, so ask the server again
    router.refresh();

    const retry = setInterval(() => {
      // In any other state it is already reconnecting, and asking again would only slow that down
      if (room.getStatus() === 'connected') room.reconnect();
    }, RETRY_EVERY_MS);
    return () => clearInterval(retry);
  }, [waiting, room, router]);

  return { canWrite, canComment };
}
