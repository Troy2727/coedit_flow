'use client';

import { nanoid } from 'nanoid';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Guest } from '@/lib/codeConnection';
import type { Host } from '@/lib/codeSessions';
import Loader from '../Loader';

// The editor is big, so the form doesn't wait for it
const CodeSession = dynamic(() => import('./CodeSession'), { ssr: false, loading: Loader });

/** Remembers a value in this browser, so a guest who comes back is the same person with the same name. */
const NAME = 'livedocs-guest-name';
const KEY = 'livedocs-guest-key';

/** The page behind a join link: type a name, and you are in. */
export default function JoinSession({ roomId, joinKey, title, host, aiEnabled }: { roomId: string; joinKey: string; title: string; host: Host; aiEnabled?: boolean }) {
  const [name, setName] = useState('');
  const [nameMissing, setNameMissing] = useState(false);
  const [guest, setGuest] = useState<Guest>();

  useEffect(() => setName(localStorage.getItem(NAME) ?? ''), []);

  function join(event: React.FormEvent) {
    event.preventDefault();
    const shownName = name.trim();
    if (!shownName) return setNameMissing(true);
    const guestKey = localStorage.getItem(KEY) ?? nanoid(32);
    localStorage.setItem(KEY, guestKey);
    localStorage.setItem(NAME, shownName);
    setGuest({ joinKey, guestKey, name: shownName });
  }

  if (guest) return <CodeSession roomId={roomId} title={title} host={host} guest={guest} aiEnabled={aiEnabled} onLeave={() => setGuest(undefined)} />;

  return (
    <main className="grid min-h-dvh content-start min-[860px]:grid-cols-2 min-[860px]:content-stretch">
      <form
        onSubmit={join}
        noValidate
        className="flex max-w-[640px] flex-col gap-6 px-5 py-7 min-[860px]:justify-center min-[860px]:gap-7 min-[860px]:px-[clamp(20px,7vw,112px)] min-[860px]:py-10"
      >
        <Image src="/assets/icons/logo-icon.svg" alt="LiveDocs" width={44} height={44} priority />
        <div>
          <h1 className="text-balance text-[clamp(32px,4.2vw,50px)] font-semibold leading-[1.06] tracking-[-0.03em]">
            {host.name} invited you to code together
          </h1>
          <p className="mt-3 text-blue-100">{title}. No account needed.</p>
        </div>
        <div>
          <label htmlFor="name" className="mb-2 block text-sm font-medium">
            Your name
          </label>
          <div className="flex flex-col gap-2 min-[480px]:flex-row">
            <input
              id="name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameMissing(false);
              }}
              maxLength={40}
              autoComplete="given-name"
              aria-invalid={nameMissing}
              aria-describedby="name-error"
              className="h-[52px] min-w-0 rounded-[10px] border border-dark-500 bg-dark-200 px-4 text-[17px] text-white outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-400/40 aria-[invalid=true]:border-[#ff8087] min-[480px]:flex-1"
            />
            <Button type="submit" className="gradient-blue h-[52px] rounded-[10px] px-6 text-base font-semibold hover:brightness-110">
              Join session
            </Button>
          </div>
          <p id="name-error" role="alert" className="mt-2 min-h-[21px] text-sm text-[#ff9ca2]">
            {nameMissing && "Enter a name so others can see who's typing."}
          </p>
        </div>
        <p className="flex max-w-[44ch] gap-2.5 text-sm text-blue-100">
          <span className="mt-[5px] size-2.5 shrink-0 rounded-full bg-red-400" aria-hidden />
          Everything typed in this session is recorded, so it can be replayed afterwards.
        </p>
      </form>

      <div
        aria-hidden
        className="flex flex-col justify-center overflow-hidden whitespace-pre bg-dark-200 py-[22px] pl-5 font-code text-sm leading-[1.9] max-[859px]:-order-1 min-[860px]:pl-[clamp(24px,5vw,80px)] min-[860px]:text-[clamp(15px,1.5vw,21px)]"
      >
        <div className="italic text-[#8395bb]">{'// Return the first letter\n// that appears only once.\n '}</div>
        <div>
          <span className="text-[#8fb0ff]">function </span>
          <span className="text-[#cfddff]">first</span>(
          <span className="inline-block h-[1.4em] w-0.5 bg-[#c2410c] align-middle" />
          <span className="ml-2 inline-block max-w-[16ch] truncate rounded-[7px] align-middle bg-[#c2410c] px-[11px] font-sans text-[clamp(14px,1.2vw,17px)] font-semibold leading-[1.75]">
            {name.trim() || 'You'}
          </span>
        </div>
      </div>
    </main>
  );
}
