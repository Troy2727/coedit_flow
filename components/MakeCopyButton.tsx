'use client';

import { useClient } from '@liveblocks/react';
import { Copy, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import Hint from '@/components/Hint';
import { copyDocument } from '@/lib/actions/room.actions';

/** Makes a copy of the document, owned by you, and opens it. */
export default function MakeCopyButton({ roomId }: { roomId: string }) {
  const router = useRouter();
  const client = useClient();
  const [copying, setCopying] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    setCopying(true);
    setFailed(false);
    // The copy is made from what Liveblocks has saved, so let the last words typed reach it first.
    for (let waited = 0; client.getSyncStatus() !== 'synchronized' && waited < 10_000; waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const id = await copyDocument(roomId);
    if (id) {
      router.push(`/documents/${id}`);
    } else {
      setCopying(false);
      setFailed(true);
    }
  }

  return (
    <Hint label={failed ? 'Could not make a copy. Try again.' : 'Make a copy'}>
      <button
        type="button"
        onClick={copy}
        disabled={copying}
        className={
          'flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm hover:bg-dark-300 disabled:opacity-60 ' +
          (failed ? 'text-[#ff9ca2]' : 'text-blue-100')
        }
        aria-label="Make a copy"
      >
        {copying ? <Loader2 className="size-5 animate-spin" /> : <Copy className="size-5" />}
        <span className="hidden min-[1360px]:inline">{copying ? 'Copying…' : 'Copy'}</span>
      </button>
    </Hint>
  );
}
