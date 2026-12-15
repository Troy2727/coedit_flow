'use client';

import { motion, useReducedMotion } from 'motion/react';
import Avatar from './Avatar';
import Hint from './Hint';

type Person = { name: string; avatar?: string; color?: string; ring?: string };

const spring = { type: 'spring', stiffness: 300, damping: 17 } as const;

/** Overlapping photos. The one under the mouse or keyboard focus rises and shows the person's name. `more` adds a "+N" for the rest. */
export default function AvatarGroup({ people, more = 0, label = 'Shared with', className }: {
  people: Person[];
  more?: number;
  /** Read out before the names. */
  label?: string;
  className?: string;
}) {
  const isCalm = useReducedMotion();
  const rise = isCalm ? undefined : { y: '-40%' };

  return (
    <span className={`flex shrink-0 -space-x-2 ${className ?? ''}`}>
      <span className="sr-only">
        {label} {people.map((person) => person.name).join(', ')}
        {more > 0 && ` and ${more} more`}
      </span>
      {people.map((person, index) => (
        <Hint key={index} label={person.name} side="top">
          <motion.span tabIndex={0} whileHover={rise} whileFocus={rise} transition={spring} className="relative flex rounded-full outline-none hover:z-10 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-blue-400">
            <Avatar color={person.color ?? ''} ring={person.ring ?? '#27344D'} photo={person.avatar} className="size-8" />
          </motion.span>
        </Hint>
      ))}
      {more > 0 && (
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-[#27344D] bg-slate-500 text-[11px] font-medium text-white">
          +{more}
        </span>
      )}
    </span>
  );
}
