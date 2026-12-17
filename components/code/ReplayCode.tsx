'use client';

import { useEffect, useRef } from 'react';
import type { Replay } from '@/lib/replay';
import { ReplayView } from './replayView';

type Props = { replay: Replay; index: number; byAuthor: boolean; solo: number | null; following: boolean; dragging: boolean; onScrollAway: () => void };

/** The code right after change number `index` (see replayView.ts). */
export default function ReplayCode({ replay, index, byAuthor, solo, following, dragging, onScrollAway }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const view = useRef<ReplayView>(undefined);

  useEffect(() => {
    view.current = new ReplayView(holder.current!, replay, onScrollAway);
    return () => view.current?.destroy();
  }, [replay, onScrollAway]);

  useEffect(() => view.current?.show(index, { byAuthor, solo, following, dragging }), [replay, onScrollAway, index, byAuthor, solo, following, dragging]);

  return (
    <div
      ref={holder}
      className="min-h-0 flex-1 [--code-gutter:60px] [--code-line:24px] [--code-size:14px] max-[860px]:[--code-gutter:46px] max-[860px]:[--code-line:22px] max-[860px]:[--code-size:13px]"
    />
  );
}
