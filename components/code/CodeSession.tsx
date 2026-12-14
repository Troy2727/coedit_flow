'use client';

import { Loader2, Lock } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast, Toaster } from 'sonner';
import { Button } from '@/components/ui/button';
import { CodeConnection, type CodeState, type Guest, passRequester } from '@/lib/codeConnection';
import DocumentTitle from '../DocumentTitle';
import CodeEditor from './CodeEditor';
import EndSession from './EndSession';
import InviteLink from './InviteLink';

type Props = {
  roomId: string;
  title: string;
  /** Only for people without an account. */
  guest?: Guest;
  /** Only for the owner: the current join link, or null while it is off. */
  joinPath?: string | null;
  onLeave?: () => void;
};

/** A live code session: the shared editor, who is here, and the owner's controls. */
export default function CodeSession(props: Props) {
  const { roomId, guest } = props;
  const [connection, setConnection] = useState<CodeConnection>();

  useEffect(() => {
    const getPass = passRequester(roomId, guest);
    let current: CodeConnection;
    const open = () => {
      current = new CodeConnection(roomId, getPass, open);
      setConnection(current);
    };
    open();
    return () => current.close();
  }, [roomId, guest]);

  return connection ? <LiveSession {...props} connection={connection} /> : null;
}

function LiveSession({ roomId, title, guest, joinPath, onLeave, connection }: Props & { connection: CodeConnection }) {
  const state = useSyncExternalStore(connection.subscribe, connection.getState);
  useJoinedMessages(state);
  const isOwner = joinPath !== undefined;

  if (state.status === 'refused' && !state.ended) return <NoAccess />;

  return (
    <main className="grid h-dvh grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto]">
      <header className="flex min-h-16 items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5">
        {guest ? <Logo /> : <Link href="/" aria-label="LiveDocs home" className="-m-1.5 p-1.5"><Logo /></Link>}
        <div className="min-w-0 flex-1">
          {isOwner ? (
            <DocumentTitle roomId={roomId} initialTitle={title} canEdit onRenamed={() => {}} />
          ) : (
            <h1 className="document-title">{title}</h1>
          )}
          <p className="truncate text-[13px] text-blue-100/70">
            {guest ? <>Joined as <span className="font-medium text-blue-100">{guest.name}</span></> : isOwner && 'You are the host'}
          </p>
        </div>
        {isOwner && state.ready && !state.ended && (
          <>
            <InviteLink roomId={roomId} path={joinPath} />
            <EndSession roomId={roomId} />
          </>
        )}
        {onLeave && (
          <Button onClick={onLeave} className="border border-dark-500 bg-transparent px-4 hover:bg-dark-350">
            Leave
          </Button>
        )}
      </header>

      {state.ready ? (
        <CodeEditor connection={connection} state={state} />
      ) : (
        <div role="status" className="flex items-center justify-center gap-3 bg-dark-200 text-blue-100">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          Opening the session...
        </div>
      )}

      <footer className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-sm font-medium sm:px-5">
        {state.ended ? (
          <p role="status" className="flex items-center gap-2">
            <Lock className="size-4 text-blue-100" aria-hidden />
            This session has ended. The code is locked.
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2.5">
              <span className="size-2.5 rounded-full bg-red-400" aria-hidden />
              Recording
            </p>
            <SavedStatus state={state} />
          </>
        )}
      </footer>
      <Toaster
        theme="dark"
        position="top-center"
        offset={{ top: 72 }}
        mobileOffset={{ top: 122 }}
        duration={3000}
        toastOptions={{
          className: '!inset-x-0 !mx-auto !w-max !max-w-full !rounded-xl !border-dark-500 !bg-dark-350 !px-4 !py-2.5 !font-sans !text-sm !text-white',
        }}
      />
    </main>
  );
}

function SavedStatus({ state: { status, waiting } }: { state: CodeState }) {
  const edits = `${waiting} ${waiting === 1 ? 'edit' : 'edits'} waiting`;
  if (status === 'joining') return null;
  if (status === 'live') return <p role="status" className="font-normal text-blue-100/70">{waiting > 0 ? 'Saving...' : 'Saved'}</p>;
  return <p role="status" className="text-amber-400">Reconnecting...{waiting > 0 && ` ${edits}`}</p>;
}

/** Says when someone comes in after us. The list of people shows when they leave. */
function useJoinedMessages({ me, people }: CodeState) {
  const greeted = useRef(new Set<string>());
  useEffect(() => {
    const us = people.find((person) => person.id === me);
    if (!us) return;
    for (const { id, name, color, since } of people) {
      if (since <= us.since || greeted.current.has(id)) continue;
      greeted.current.add(id);
      toast(`${name} joined`, { icon: <span className="block size-2.5 rounded-full" style={{ backgroundColor: color }} /> });
    }
  }, [me, people]);
}

const Logo = () => <Image src="/assets/icons/logo-icon.svg" alt="" width={34} height={34} />;

function NoAccess() {
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-3 px-5 text-center">
      <h1 className="text-28-semibold">You can&apos;t open this session</h1>
      <p className="max-w-[44ch] text-blue-100">
        It may have been deleted, or your access to it has changed. Ask the host for a new link.
      </p>
    </main>
  );
}
