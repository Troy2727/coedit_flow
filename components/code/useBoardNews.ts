import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import { drawingIn, sharedElements } from '@/lib/drawing';

/** Whether the whiteboard has something on it that this person hasn't looked at. */
export function useBoardNews(doc: Y.Doc, isOpen: boolean): boolean {
  // Whatever was drawn before they arrived counts
  const [news, setNews] = useState(() => sharedElements(doc).some((element) => !element.isDeleted));
  useEffect(() => {
    if (isOpen) return setNews(false);
    const map = drawingIn(doc);
    const onChange = (_: unknown, transaction: Y.Transaction) => {
      if (!transaction.local) setNews(true); // someone else's
    };
    map.observe(onChange);
    return () => map.unobserve(onChange);
  }, [doc, isOpen]);
  return news && !isOpen;
}
