'use client';

import { SquareCode } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createCodeSession } from '@/lib/actions/room.actions';
import { Button } from './ui/button';

/** Creates a code session owned by the user and opens it. */
export default function AddCodeSessionBtn() {
  const router = useRouter();
  const [creating, setCreating] = useState(false);

  async function create() {
    setCreating(true);
    const roomId = await createCodeSession().catch(() => undefined);
    if (roomId) router.push(`/code/${roomId}`);
    else setCreating(false);
  }

  return (
    <Button
      type="button"
      onClick={create}
      disabled={creating}
      className="glass h-12 gap-2 rounded-xl px-5 text-base font-semibold hover:bg-white/[0.16] sm:h-11"
      aria-label="New code session"
    >
      <SquareCode className="size-5" aria-hidden />
      Code session
    </Button>
  );
}
