'use client';

import { getJoinLink, setJoinLink } from '@/lib/actions/room.actions';
import LinkDialog from './LinkDialog';

/** The owner's button for the link that lets people into a live session. */
export default function InviteLink({ roomId, path }: { roomId: string; path: string | null }) {
  return (
    <LinkDialog
      button="Invite"
      title="Invite people to code"
      description="They enter a name and start typing. No account needed. The link stops working when you end the session."
      whoCan="Anyone with the link can join"
      fieldName="Join link"
      whenOff="Nobody new can join. People who are already here can stay. Turning it on again makes a new link."
      path={path}
      getPath={() => getJoinLink(roomId)}
      turnOn={(on) => setJoinLink(roomId, on)}
    />
  );
}
