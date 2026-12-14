'use client';

import { getReplayLink, setReplayLink } from '@/lib/actions/room.actions';
import LinkDialog from './LinkDialog';

/** The owner's button for the link that lets anyone watch the replay. It is off until they turn it on. */
export default function ShareReplay({ roomId, path }: { roomId: string; path: string | null }) {
  return (
    <LinkDialog
      button="Share replay"
      title="Share this replay"
      description="People watch it in their browser. No account needed. They see the code and everyone's names, and can't change anything."
      whoCan="Anyone with the link can watch"
      fieldName="Replay link"
      whenOff="Only people you gave access to can watch. Turning it on makes a new link, and older links stay off."
      path={path}
      getPath={() => getReplayLink(roomId)}
      turnOn={(on) => setReplayLink(roomId, on)}
    />
  );
}
