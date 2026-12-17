'use client';

import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { savePreview } from '@/lib/actions/room.actions';
import { type GetPass, passRequester, type Watcher } from '@/lib/codeConnection';
import type { Host } from '@/lib/codeSessions';
import { previewOfReplay } from '@/lib/preview';
import { inWords, loadReplay, type Replay as Recording } from '@/lib/replay';
import Notice from './Notice';
import ReplayPlayer from './ReplayPlayer';
import SessionHeader from './SessionHeader';
import SessionNotes from './SessionNotes';
import ShareReplay from './ShareReplay';

type Props = {
  roomId: string;
  title: string;
  host: Host;
  /** For people who came through the replay link. */
  watcher?: Watcher;
  /** For people who were in the session already: what let them in. */
  getPass?: GetPass;
  /** Only for the owner: the current replay link, or null while it is off. */
  replayPath?: string | null;
  hasHome?: boolean;
  startsPlaying?: boolean;
};

/** The replay of a code session, for everyone who may see it. */
export default function Replay({ roomId, title, host, watcher, getPass, replayPath, hasHome = true, startsPlaying = false }: Props) {
  // Made once: a rename refreshes the props, and that shouldn't start the replay over
  const [load] = useState(() => {
    const pass = getPass ?? passRequester(roomId, watcher);
    return () => loadReplay(roomId, pass, host);
  });
  const [recording, setRecording] = useState<Recording | 'loading' | 'failed' | 'refused'>('loading');

  const isOwner = replayPath !== undefined;
  const open = useCallback(() => {
    setRecording('loading');
    load().then((replay) => {
      setRecording(replay);
      // Sessions that ended before cards showed who typed get their faces here, one at a time, when the owner opens them
      if (isOwner && replay !== 'refused' && replay.people.length > 0) {
        const now = previewOfReplay(replay);
        void savePreview(roomId, now.preview, now.timeline, now.people);
      }
    }, () => setRecording('failed'));
  }, [load, isOwner, roomId]);
  useEffect(open, [open]);

  if (recording === 'refused') {
    return <Notice title="You can't watch this replay">It may have been deleted, or the link was turned off. Ask the host for a new one.</Notice>;
  }

  const isReady = typeof recording === 'object';
  return (
    <main className="grid h-dvh overflow-hidden grid-cols-[minmax(0,1fr)_304px] grid-rows-[auto_minmax(0,1fr)_auto] max-[860px]:grid-cols-1 max-[860px]:grid-rows-[auto_minmax(0,1fr)_auto_auto]">
      <SessionHeader
        roomId={roomId}
        title={title}
        canRename={isOwner}
        hasHome={hasHome}
        note={isReady && recording.people.length > 0 ? `${inWords(recording.times[recording.times.length - 1]).replace(/s$/, '')} replay` : 'Replay'}
      >
        {isOwner && (
          <>
            <SessionNotes roomId={roomId} />
            <ShareReplay roomId={roomId} path={replayPath} />
          </>
        )}
      </SessionHeader>

      {isReady && recording.people.length > 0 ? (
        <ReplayPlayer replay={recording} startsPlaying={startsPlaying} />
      ) : (
        <div role="status" className="col-span-full flex flex-col items-center justify-center gap-4 bg-dark-200 px-5 text-center text-blue-100">
          {recording === 'loading' && (
            <p className="flex items-center gap-3">
              <Loader2 className="size-5 animate-spin" aria-hidden />
              Opening the replay...
            </p>
          )}
          {recording === 'failed' && (
            <>
              <p>The replay couldn&apos;t be loaded. Please check your connection.</p>
              <Button onClick={open} className="gradient-blue">Try again</Button>
            </>
          )}
          {isReady && <p>Nothing was typed in this session.</p>}
        </div>
      )}
    </main>
  );
}
