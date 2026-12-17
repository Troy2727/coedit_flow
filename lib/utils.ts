import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Join class names; later Tailwind classes win over earlier ones (used by components/ui). */
export function cn(...classes: ClassValue[]) {
  return twMerge(clsx(classes));
}

/**
 * Server actions can only return plain JSON values to the client, and the
 * Liveblocks SDK returns objects with Dates and class instances.
 */
export const parseStringify = <T = any>(value: unknown): T => JSON.parse(JSON.stringify(value));

/**
 * Liveblocks room permissions for each role. Commenters can read, show their cursor and comment;
 * viewers can read and show their cursor. Liveblocks enforces these, not only the UI.
 */
export function getAccessType(role: UserType | GeneralAccess): AccessType {
  if (role === 'creator' || role === 'editor') return ['room:write'];
  if (role === 'commenter') return ['room:read', 'room:presence:write', 'comments:write'];
  return ['room:read', 'room:presence:write'];
}

/** The role a set of Liveblocks room permissions gives; the reverse of getAccessType. */
export function getUserType(access: readonly string[] | null | undefined): 'editor' | 'commenter' | 'viewer' {
  if (access?.includes('room:write')) return 'editor';
  if (access?.includes('comments:write')) return 'commenter';
  return 'viewer';
}

const UNITS: [unit: Intl.RelativeTimeFormatUnit, seconds: number][] = [
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

/** "Just now", "5 minutes ago", "2 days ago", "3 weeks ago". */
export function dateConverter(timestamp: string): string {
  const secondsAgo = (Date.now() - new Date(timestamp).getTime()) / 1000;
  for (const [unit, size] of UNITS) {
    if (secondsAgo >= size) return relative.format(-Math.floor(secondsAgo / size), unit);
  }
  return 'just now';
}

// Cursor labels show white text on these, so each keeps at least 4.5:1 contrast
// with white (WCAG AA) and stays visible on the dark page.
export const cursorColors = {
  Blue: '#2563EB',
  Violet: '#7C3AED',
  Pink: '#DB2777',
  Red: '#DC2626',
  Orange: '#C2410C',
  Emerald: '#047857',
  Teal: '#0F766E',
  Sky: '#0369A1',
  Purple: '#9333EA',
  Rose: '#BE185D',
  Amber: '#A16207',
  Green: '#15803D',
};

export const brightColors = Object.values(cursorColors);

/** Lighter versions, for thin lines on the dark page. Color-blind people can tell these apart too. */
export const lightColors: Record<string, string> = {
  [cursorColors.Blue]: '#74B0FF',
  [cursorColors.Violet]: '#A15CF6',
  [cursorColors.Pink]: '#F04C84',
  [cursorColors.Red]: '#F04E50',
  [cursorColors.Orange]: '#FFA55E',
  [cursorColors.Emerald]: '#48F2C2',
  [cursorColors.Teal]: '#57F4D6',
  [cursorColors.Sky]: '#69B9F5',
  [cursorColors.Purple]: '#AA58F3',
  [cursorColors.Rose]: '#F7486C',
  [cursorColors.Amber]: '#FFB32E',
  [cursorColors.Green]: '#8BF3B0',
};

// Next to each other, these look like the same color
const { Blue, Sky, Violet, Purple, Pink, Rose, Red, Orange, Amber, Emerald, Teal, Green } = cursorColors;
const lookAlikes = [[Blue, Sky], [Violet, Purple], [Pink, Rose, Red], [Orange, Amber], [Emerald, Teal, Green]];
export const looksLike = (a: string) => (b: string) => lookAlikes.some((group) => group.includes(a) && group.includes(b));

/** Colors tell people apart, so this is the wanted color if it stands out from the used ones, or else a free one. */
export function pickColor(wanted: string, used: string[]): string {
  const isSame = (a: string) => (b: string) => a === b;
  // With more than five people some will look alike, but still no two are the same
  for (const clashes of [looksLike, isSame]) {
    const free = [wanted, ...brightColors].find((color) => !used.some(clashes(color)));
    if (free) return free;
  }
  return wanted;
}

/** The user's saved cursor color, or a stable default picked from their id. */
export function getCursorColor(userId: string, savedColor: unknown): string {
  if (typeof savedColor === 'string' && brightColors.includes(savedColor)) return savedColor;
  let hash = 0;
  for (const char of userId) hash += char.charCodeAt(0);
  return brightColors[hash % brightColors.length];
}
