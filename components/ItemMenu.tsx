'use client';

import { Copy, Ellipsis, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { copyDocument } from '@/lib/actions/room.actions';
import { DeleteDialog } from './DeleteModal';
import { Dialog } from './ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

/** The "more" button of a card on the home page. Only the owner sees it; the server checks again. */
export default function ItemMenu({ roomId, title, isCode }: { roomId: string; title: string; isCode: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [copying, setCopying] = useState<'no' | 'yes' | 'failed'>('no');
  const router = useRouter();

  async function copy() {
    setCopying('yes');
    const id = await copyDocument(roomId);
    if (id) router.push(`/documents/${id}`);
    else setCopying('failed');
  }

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger
          aria-label={`More for ${title}`}
          className="flex size-11 items-center justify-center rounded-xl text-blue-100 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400 data-[state=open]:bg-white/10"
        >
          <Ellipsis className="size-5" aria-hidden />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-44 rounded-xl border-white/15 bg-dark-350 p-1.5 text-white shadow-2xl">
          {!isCode && (
            <button
              type="button"
              onClick={copy}
              disabled={copying === 'yes'}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left outline-none hover:bg-white/10 focus-visible:bg-white/10 disabled:opacity-60"
            >
              <Copy className="size-4" aria-hidden />
              {copying === 'yes' ? 'Copying…' : copying === 'failed' ? 'Could not copy. Try again' : 'Make a copy'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              setIsDeleting(true);
            }}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[#ff9ca2] outline-none hover:bg-white/10 focus-visible:bg-white/10"
          >
            <Trash2 className="size-4" aria-hidden />
            Delete
          </button>
        </PopoverContent>
      </Popover>
      <Dialog open={isDeleting} onOpenChange={setIsDeleting}>
        <DeleteDialog roomId={roomId} what={isCode ? 'code session' : 'document'} />
      </Dialog>
    </>
  );
}
