'use client';

import { useOthers } from '@liveblocks/react/suspense';
import { useEffect, useState } from 'react';
import AvatarGroup from './AvatarGroup';

/** Fewer faces on phones, where the title needs the room. */
function useShown() {
  const [shown, setShown] = useState(4);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 640px)');
    const update = () => setShown(wide.matches ? 4 : 2);
    update();
    wide.addEventListener('change', update);
    return () => wide.removeEventListener('change', update);
  }, []);
  return shown;
}

/** Avatars of everyone else in the document right now, ringed in their cursor color. */
export default function ActiveCollaborators() {
  const people = useOthers().map(({ info }) => ({ name: info.name, avatar: info.avatar, ring: info.color }));
  const shown = useShown();
  if (people.length === 0) return null;
  return (
    <div className="collaborators-list" role="group" aria-label="People in this document">
      <AvatarGroup people={people.slice(0, shown)} more={people.length - shown} label="Here now:" />
    </div>
  );
}
