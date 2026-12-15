'use client';

import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createDocument } from '@/lib/actions/room.actions';
import { Button } from './ui/button';

/** Creates an empty document owned by the user and opens it. */
export default function AddDocumentBtn({ userId, email }: AddDocumentBtnProps) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);

  async function create() {
    setCreating(true);
    const room = await createDocument({ userId, email });
    if (room) router.push(`/documents/${room.id}`);
    else setCreating(false);
  }

  return (
    <Button type="button" onClick={create} disabled={creating} className="gradient-blue h-12 gap-2 rounded-xl px-5 text-base font-semibold shadow-[0_0_14px_rgba(61,139,255,0.35)] transition-shadow duration-150 hover:shadow-[0_0_20px_rgba(61,139,255,0.6)] sm:h-11" aria-label="Start a blank document">
      <Plus className="size-5" aria-hidden />
      Document
    </Button>
  );
}
