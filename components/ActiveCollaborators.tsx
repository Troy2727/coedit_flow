'use client';

import { useOthers } from '@liveblocks/react/suspense';
import AvatarGroup from './AvatarGroup';

const SHOWN = 4;

/** Avatars of everyone else in the document right now, ringed in their cursor color. */
export default function ActiveCollaborators() {
  const people = useOthers().map(({ info }) => ({ name: info.name, avatar: info.avatar, ring: info.color }));
  if (people.length === 0) return null;
  return (
    <div className="collaborators-list" role="group" aria-label="People in this document">
      <AvatarGroup people={people.slice(0, SHOWN)} more={people.length - SHOWN} label="Here now:" />
    </div>
  );
}
