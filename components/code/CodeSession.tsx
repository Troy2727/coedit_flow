'use client';

import { Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast, Toaster } from 'sonner';
import { Button } from '@/components/ui/button';
import { CodeConnection, type CodeState, type GetPass, type Guest, passRequester } from '@/lib/codeConnection';
import type { Host } from '@/lib/codeSessions';
import Avatar from '../Avatar';
import CodeEditor from './CodeEditor';
import EndSession from './EndSession';
import InviteLink from './InviteLink';
import Notice from './Notice';
import Replay from './Replay';
import SessionHeader from './SessionHeader';
import SessionNotes from './SessionNotes';

type Props = {
  roomId: string;
  title: string;
  host: Host;
  /** Only for people without an account. */
  guest?: Guest;
  /** Only for the owner: where these links lead now, or null while they are off. */
  joinPath?: string | null;
  replayPath?: string | null;
  ended?: boolean;
  /** Whether the server can run the AI assistant. */
  aiEnabled?: boolean;
  /** Only for the owner: whether everyone may use AI (see AiAssistant.tsx). */
  aiForEveryone?: boolean;
  onLeave?: () => void;
};

/** A code session: live until its owner ends it, and its replay from then on. */
export default function CodeSession(props: Props) {
  const { roomId, title, host, guest, replayPath } = props;
  const [wasOver] = useState(props.ended);
  // Kept for the replay too, because it remembers that a guest was let in
  const [getPass] = useState(() => passRequester(roomId, guest));
  const [connection, setConnection] = useState<CodeConnection>();

  useEffect(() => {
    if (wasOver) return;
    let current: CodeConnection;
    const open = (full: boolean) => {
      current = new CodeConnection(roomId, getPass, open, full);
      setConnection(current);
    };
    open(false);
    return () => current.close();
  }, [wasOver, roomId, getPass]);

  if (wasOver) return <Replay roomId={roomId} title={title} host={host} getPass={getPass} replayPath={replayPath} />;
  return connection ? <OpenSession {...props} getPass={getPass} connection={connection} /> : null;
}

function OpenSession({ connection, getPass, ...props }: Props & { connection: CodeConnection; getPass: GetPass }) {
  const state = useSyncExternalStore(connection.subscribe, connection.getState);
  const [title, setTitle] = useState(props.title);
  const isOwner = props.joinPath !== undefined;
  useMessages(state, props.host);

  if (state.status === 'refused') {
    return <Notice title="You can't open this session">It may have been deleted, or your access to it has changed. Ask the host for a new link.</Notice>;
  }
  return (
    <>
      {state.ended ? (
        <Replay
          roomId={props.roomId}
          title={title}
          host={props.host}
          getPass={getPass}
          replayPath={props.replayPath}
          hasHome={!props.guest}
          startsPlaying={isOwner && state.ready && !window.matchMedia('(prefers-reduced-motion: reduce)').matches}
        />
      ) : (
        <LiveSession {...props} title={title} onRenamed={setTitle} isOwner={isOwner} connection={connection} state={state} getPass={getPass} />
      )}
      <Toaster
        theme="dark"
        position="top-center"
        offset={{ top: 72 }}
        mobileOffset={{ top: 122 }}
        duration={3000}
        toastOptions={{
          classNames: { icon: '!size-6' }, // a face: the default 16 px squeezes it
          className: '!inset-x-0 !mx-auto !w-max !max-w-full !rounded-xl !border-dark-500 !bg-dark-350 !px-4 !py-2.5 !font-sans !text-sm !text-white',
        }}
      />
    </>
  );
}

type LiveProps = Props & { onRenamed: (title: string) => void; isOwner: boolean; connection: CodeConnection; state: CodeState; getPass: GetPass };

/** The shared editor, who is here, and the owner's controls. */
function LiveSession({ roomId, title, host, guest, joinPath, onLeave, onRenamed, isOwner, connection, state, getPass, aiEnabled, aiForEveryone }: LiveProps) {
  return (
    <main className="grid h-dvh grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto]">
      <SessionHeader
        roomId={roomId}
        title={title}
        canRename={isOwner}
        onRenamed={onRenamed}
        hasHome={!guest}
        note={guest ? <>Joined as <span className="font-medium text-blue-100">{guest.name}</span></> : isOwner && 'You are the host'}
      >
        {isOwner && state.ready && (
          <>
            <SessionNotes roomId={roomId} />
            <InviteLink roomId={roomId} path={joinPath!} />
            <EndSession roomId={roomId} />
          </>
        )}
        {onLeave && (
          <Button onClick={onLeave} className="border border-dark-500 bg-transparent px-4 hover:bg-dark-350">
            Leave
          </Button>
        )}
      </SessionHeader>

      {state.ready ? (
        <CodeEditor
          roomId={roomId}
          connection={connection}
          state={state}
          host={host}
          getPass={getPass}
          aiEnabled={aiEnabled}
          aiForEveryone={aiForEveryone}
        />
      ) : (
        <div role="status" className="flex items-center justify-center gap-3 bg-dark-200 text-blue-100">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          Opening the session...
        </div>
      )}

      <footer className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-sm font-medium sm:px-5">
        <p className="flex items-center gap-2.5">
          <span className="size-2.5 shrink-0 rounded-full bg-red-400" aria-hidden />
          Recording automatically. {isOwner ? 'End the session to watch the replay.' : 'The replay opens when the host ends the session.'}
        </p>
        <SavedStatus state={state} />
      </footer>
    </main>
  );
}

function SavedStatus({ state: { status, waiting, full } }: { state: CodeState }) {
  const edits = `${waiting} ${waiting === 1 ? 'edit' : 'edits'} waiting`;
  if (status === 'joining') return null;
  if (status === 'live' && full) return <p role="alert" className="text-amber-400">This session is full, so the code is locked.</p>;
  if (status === 'live') return <p role="status" className="font-normal text-blue-100/70">{waiting > 0 ? 'Saving...' : 'Saved'}</p>;
  return <p role="status" className="text-amber-400">Reconnecting...{waiting > 0 && ` ${edits}`}</p>;
}

/** Says when someone comes in after us, and when the session ends. The list of people shows when they leave. */
function useMessages({ me, people, ready, ended }: CodeState, host: Host) {
  const greeted = useRef(new Set<string>());
  useEffect(() => {
    const us = people.find((person) => person.id === me);
    if (!us) return;
    for (const { id, name, color, since } of people) {
      if (since <= us.since || greeted.current.has(id)) continue;
      greeted.current.add(id);
      toast(`${name} joined`, { icon: <Avatar color={color} photo={id === host.id ? host.photo : undefined} /> });
    }
  }, [me, people, host]);

  useEffect(() => {
    if (ready && ended) toast('The session has ended. This is the replay.');
  }, [ready, ended]);
}
