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
      className="flex gap-1 border border-dark-500 bg-dark-350 shadow-md hover:bg-dark-500"
      aria-label="New code session"
    >
      <SquareCode className="size-6" aria-hidden />
      <span className="hidden sm:block">New code session</span>
    </Button>
  );
}
