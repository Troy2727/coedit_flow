'use client';

import * as Tooltip from '@radix-ui/react-tooltip';
import type { ReactElement } from 'react';

import { cn } from '@/lib/utils';

/** Names a control on hover or keyboard focus. "Undo (Ctrl+Z)" shows as "Undo" and a key. */
export default function Hint({ label, side = 'bottom', className, children }: {
  label: string;
  side?: 'top' | 'bottom';
  className?: string;
  children: ReactElement;
}) {
  const [, text, keys] = label.match(/^(.*?)(?: \(((?:Ctrl|Shift|Space).*)\))?$/) ?? [];

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        asChild
        // A menu hands focus back to its button when it closes; only keyboard focus should show the hint.
        onFocus={(e) => {
          if (!e.target.matches(':focus-visible')) e.preventDefault();
        }}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          className={cn(
            'z-50 flex origin-[--radix-tooltip-content-transform-origin] items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-dark-100 shadow-lg animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
            className,
          )}
        >
          {text}
          {keys && <kbd className="rounded bg-slate-200 px-1.5 py-0.5 font-sans text-[11px] leading-none text-slate-600">{keys}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
