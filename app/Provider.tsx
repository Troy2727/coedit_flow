'use client';

import { useUser } from '@clerk/nextjs';
import { LiveblocksProvider } from '@liveblocks/react/suspense';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import { getClerkUsers, getDocumentUsers } from '@/lib/actions/user.actions';

/** Connects the app to Liveblocks and tells it how to look up people for avatars and @mentions. */
export default function Provider({ children }: { children: ReactNode }) {
  const { user } = useUser();
  const myEmail = user?.emailAddresses[0].emailAddress ?? '';

  return (
    <LiveblocksProvider
      authEndpoint="/api/liveblocks-auth"
      resolveUsers={({ userIds }) => getClerkUsers({ userIds })}
      resolveMentionSuggestions={async ({ text, roomId }) =>
        (await getDocumentUsers({ roomId, currentUser: myEmail, text })) ?? []
      }
    >
      <TooltipProvider delayDuration={400}>
        {children}
      </TooltipProvider>
    </LiveblocksProvider>
  );
}
