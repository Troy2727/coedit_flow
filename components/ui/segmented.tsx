'use client';

import { useRef } from 'react';
import { cn } from '@/lib/utils';

/** A few choices in one row. The highlight stretches toward the one you pick. */
export function Segmented<Value extends string | number>({ label, options, value, onChange, className }: {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
}) {
  const place = options.findIndex((option) => option.value === value);
  const before = useRef(place);
  const [lead, trail] = place >= before.current ? ['right', 'left'] : ['left', 'right'];
  before.current = place;

  return (
    <div role="group" aria-label={label} className="rounded-[10px] bg-dark-100 p-[3px]">
      <div className="relative grid auto-cols-fr grid-flow-col">
        <span
          aria-hidden
          className="absolute inset-y-0 rounded-[7px] bg-dark-400 motion-reduce:!transition-none"
          style={{
            left: `${(place / options.length) * 100}%`,
            right: `${((options.length - 1 - place) / options.length) * 100}%`,
            transition: `${lead} .16s ease-out, ${trail} .38s cubic-bezier(.16, 1, .3, 1)`,
          }}
        />
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative h-8 whitespace-nowrap rounded-[7px] px-3 text-[13px] font-medium tabular-nums text-[#8598bf] transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 aria-pressed:text-white [@media(pointer:coarse)_and_(min-height:501px)]:h-10',
              className,
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
