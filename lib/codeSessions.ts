import { createHash, createHmac, timingSafeEqual } from 'crypto';

// Server only: who may enter a code session. Everything here is signed with the secret
// shared with the sync server (see sync-server/README.md).

/** One person in a code session, as the sync server and everyone else sees them. */
export type CodePerson = { user: string; name: string; color: string; role: 'owner' | 'editor' | 'viewer' };

/** Without the sync server's settings, the app doesn't offer code sessions. */
export const codeSessionsEnabled = Boolean(process.env.SYNC_SECRET && process.env.NEXT_PUBLIC_SYNC_URL);

const sign = (text: string) => createHmac('sha256', process.env.SYNC_SECRET as string).update(text).digest('base64url');

function isSame(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Opens the sync server for one person in one session, for one minute. Never log it or put it in a URL. */
export function signPass(room: string, person: CodePerson): string {
  const exp = Math.floor(Date.now() / 1000) + 60;
  const payload = Buffer.from(JSON.stringify({ room, ...person, exp })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/**
 * The last part of a join link. Only this server can work it out from the link id saved on
 * the room, so seeing a room's details is not enough to get in. A new id kills older links.
 */
const joinKey = (roomId: string, linkId: string) => sign(`join:${roomId}:${linkId}`).slice(0, 22);

export const joinPath = (roomId: string, linkId: string) => `/join/${roomId}/${joinKey(roomId, linkId)}`;

/** Whether `key` belongs to the join link this session has right now. */
export function canJoin(room: { id: string; metadata: Record<string, unknown> }, key: unknown): boolean {
  const { kind, link } = room.metadata;
  return kind === 'code' && typeof link === 'string' && isSame(key, joinKey(room.id, link));
}

/**
 * Guests have no account, so their browser keeps a random key and everyone else sees only
 * this hash of it. The same browser is always the same person, and nobody can pose as them.
 */
export const guestId = (roomId: string, guestKey: string) =>
  `guest-${createHash('sha256').update(`${roomId}:${guestKey}`).digest('base64url').slice(0, 16)}`;

/** Lets a guest who is already in come back after losing the connection, even if the link was turned off. */
export const guestTicket = (roomId: string, user: string) => sign(`guest:${roomId}:${user}`);

export const canReturn = (roomId: string, user: string, ticket: unknown) => isSame(ticket, guestTicket(roomId, user));
