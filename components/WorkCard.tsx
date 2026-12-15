'use client';

import { FileText, Play, SquareCode } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { Watcher } from '@/lib/codeConnection';
import { cn } from '@/lib/utils';
import AvatarGroup from './AvatarGroup';
import CodePreview from './CodePreview';

/** A person's photo, or for someone known only by their cursor color in a code session, that color's face. */
export type Face = { name: string; avatar?: string; color?: string };

type Props = {
  roomId: string;
  href: string;
  title: string;
  /** When it was last opened, or whatever else there is to say about it. */
  note: string;
  isCode: boolean;
  /** Only for code sessions: an ended one opens as a replay. */
  ended?: boolean;
  /** What was saved for this card (see lib/preview.ts). */
  preview?: string;
  timeline?: string;
  /** Code sessions only: who typed, as saved. */
  people?: string;
  /** For a session of someone else, shown with its replay link. */
  watcher?: Watcher;
  /** Who else has access, or for a code session, who typed. */
  faces?: Face[];
  /** How many more than the faces shown. */
  more?: number;
  /** The "more" button, for people who may do more than open it. */
  menu?: React.ReactNode;
};

/** The top of a document's card: a sheet with its first lines (see CardPreview), or gray lines until there are any. */
function PagePreview({ title, text }: { title: string; text?: string }) {
  return (
    <span className="mx-5 mt-3.5 block flex-1 overflow-hidden rounded-t-xl border border-b-0 border-white/15 bg-gradient-to-br from-white/15 to-white/5 px-4 pt-3 text-xs leading-normal text-blue-50/80 sm:mx-8 sm:mt-6 sm:px-5 sm:pt-4">
      {text ? (
        text.split('\n').map((line, index) => {
          const [, mark, words] = /^(# |\[x\] |\[ \] )?(.*)$/.exec(line) ?? [];
          if (mark === '# ') {
            return <span key={index} className={cn('block truncate font-semibold text-white', index === 0 ? 'mb-1 text-[15px] sm:text-[17px]' : 'mb-0.5 mt-2 text-[13px]')}>{words}</span>;
          }
          if (!mark) return <span key={index} className="line-clamp-3 break-words">{words}</span>;
          return (
            <span key={index} className="mt-1.5 flex items-center gap-2">
              <span className={cn('size-3 shrink-0 rounded-[4px] border border-blue-100/60', mark === '[x] ' && 'border-blue-500 bg-blue-500')} />
              <span className="truncate">{words}</span>
            </span>
          );
        })
      ) : (
        <>
          <span className="block truncate text-[15px] font-semibold text-white">{title}</span>
          {[92, 84, 58].map((width) => (
            <span key={width} className="mt-2.5 block h-1.5 rounded-full bg-blue-100/25" style={{ width: `${width}%` }} />
          ))}
        </>
      )}
    </span>
  );
}

/** A document or code session on the home page. The whole card opens it, and a replay plays while the mouse is on it. */
export default function WorkCard({ roomId, href, title, note, isCode, ended, preview, timeline, people, watcher, faces = [], more, menu }: Props) {
  const [isPlaying, setIsPlaying] = useState(false);
  const Icon = isCode ? SquareCode : FileText;
  return (
    <div
      className="glass glass-frame card-glow relative flex flex-col overflow-hidden rounded-[20px] hover:bg-white/[0.14] motion-safe:hover:-translate-y-1"
      onPointerEnter={({ pointerType }) => {
        const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (ended && pointerType === 'mouse' && !isCalm) setIsPlaying(true);
      }}
      onPointerLeave={() => setIsPlaying(false)}
    >
      <span aria-hidden className="relative flex h-[104px] flex-col overflow-hidden border-b border-white/10 bg-dark-100/45 sm:h-[200px]">
        {isCode ? (
          <CodePreview roomId={roomId} ended={ended} watcher={watcher} code={preview} timeline={timeline} people={people} isPlaying={isPlaying} />
        ) : (
          <PagePreview title={title} text={preview} />
        )}
      </span>

      <div className="flex items-center gap-2 py-2.5 pl-4 pr-2 sm:py-3">
        <div className="min-w-0 flex-1">
          {/* The link covers the card, below the "more" button */}
          <Link
            href={href}
            title={title}
            className="block truncate font-semibold outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-blue-400"
          >
            {title}
          </Link>
          <p className="flex items-center gap-1.5 text-sm text-blue-100">
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="truncate">
              <span className="sr-only">{isCode ? 'Code session. ' : 'Document. '}</span>
              {note}
            </span>
          </p>
        </div>

        {isCode && (
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium',
              ended ? 'bg-white/15' : 'bg-emerald-400/20 text-emerald-200',
            )}
          >
            {ended ? <Play className="size-3 fill-current" aria-hidden /> : <span className="size-2 rounded-full bg-emerald-400" />}
            {ended ? 'Replay' : 'Open'}
          </span>
        )}

        {faces.length > 0 && <AvatarGroup people={faces} more={more} label={isCode ? 'Typed by' : 'Shared with'} className="relative z-10" />}

        <div className="relative z-10 -my-2 empty:hidden">{menu}</div>
      </div>
    </div>
  );
}
