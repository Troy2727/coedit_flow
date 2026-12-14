import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import CodeSession from '@/components/code/CodeSession';
import { getDocument } from '@/lib/actions/room.actions';
import { codeSessionsEnabled, joinPath } from '@/lib/codeSessions';

/** A code session, for its owner and anyone signed in who was given access. Guests come in through /join. */
export default async function CodePage({ params: { id } }: SearchParamProps) {
  const user = await currentUser();
  if (!user) redirect('/modern-sign-in');
  const email = user.emailAddresses[0].emailAddress;

  const room = await getDocument({ roomId: id, userId: email });
  if (!codeSessionsEnabled || room?.metadata.kind !== 'code') redirect('/');
  const { title, link } = room.metadata;

  return (
    <CodeSession
      roomId={id}
      title={title}
      joinPath={room.metadata.email === email ? (link ? joinPath(id, link) : null) : undefined}
    />
  );
}
