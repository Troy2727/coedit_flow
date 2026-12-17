import { currentUser, type User } from '@clerk/nextjs/server';
import type { RoomData } from '@liveblocks/node';
import { canOpen, canReturn, findSession, guestId, guestTicket, signPass, type CodePerson } from '@/lib/codeSessions';
import { getCursorColor } from '@/lib/utils';

// Line breaks, invisible characters, and the ones that turn text around
const UNPRINTABLE = new RegExp('[\\p{C}\\s]+', 'gu');

/**
 * Gives out the pass that opens the live connection to a code session, and its replay. Who
 * someone is and what they may do is decided here, from their link or their account.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Object(await request.json().catch(() => null));
  const isGuest = 'joinKey' in body;
  const isWatcher = 'replayKey' in body;
  const account = isGuest || isWatcher ? null : await currentUser();
  // A sign-in that went stale while the computer slept is renewed by Clerk, so the browser tries again.
  if (!isGuest && !isWatcher && !account) return Response.json({ error: 'You are not signed in' }, { status: 401 });

  const room = await findSession(id);
  const person = room && (account ? asMember(room, account) : isGuest ? asGuest(room, body) : asWatcher(room, body));
  if (!person) return Response.json({ error: 'You do not have access to this session' }, { status: 403 });

  return Response.json({
    ...person,
    pass: signPass(id, person),
    ticket: isGuest ? guestTicket(id, person.user) : undefined,
  });
}

/** Someone with the join link and a name. No account needed. */
function asGuest(room: RoomData, { joinKey, guestKey, name, ticket }: Record<string, unknown>): CodePerson | undefined {
  if (typeof guestKey !== 'string' || guestKey.length < 20 || typeof name !== 'string') return undefined;
  const user = guestId(room.id, guestKey);
  if (!canOpen('join', room, joinKey) && !canReturn(room.id, user, ticket)) return undefined;
  const shownName = name.replace(UNPRINTABLE, ' ').trim().slice(0, 40);
  return shownName ? { user, name: shownName, color: getCursorColor(user, undefined), role: 'editor' } : undefined;
}

/** Someone with the replay link. Nobody sees who is watching, so they all count as the same person. */
function asWatcher(room: RoomData, { replayKey }: Record<string, unknown>): CodePerson | undefined {
  return canOpen('replay', room, replayKey) ? { user: 'watcher', name: 'Watcher', color: '', role: 'viewer' } : undefined;
}

/** The owner, or someone signed in whom the owner gave access to. */
function asMember(room: RoomData, account: User): CodePerson | undefined {
  const email = account.emailAddresses[0].emailAddress;
  const access = (room.usersAccesses[email] ?? room.defaultAccesses) as string[];
  if (access.length === 0) return undefined;
  return {
    user: account.id,
    name: account.firstName || 'Host',
    color: getCursorColor(account.id, account.publicMetadata.cursorColor),
    role: room.metadata.email === email ? 'owner' : access.includes('room:write') ? 'editor' : 'viewer',
  };
}
