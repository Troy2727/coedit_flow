import type { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { nanoid } from 'nanoid';
import { iconFile, RATES } from './boardComponents';

// The ready-made shapes and starting diagrams on the whiteboard, as Excalidraw's own element recipes.

type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];

const INK = '#1e1e1e';
const FONT = 6; // Excalidraw's Nunito: clean lettering instead of hand-drawn

// Every card is the same quiet box, and only its icon changes color (see lib/boardComponents.ts). These are
// the light theme's colors: the dark theme turns this pale blue into a navy card.
const CARD_FILL = '#d6e4ff';
const CARD_EDGE = '#a9bce8';

export const SHAPES = {
  client: { label: 'Client' },
  server: { label: 'Server' },
  database: { label: 'Database' },
  cache: { label: 'Cache' },
  queue: { label: 'Queue' },
  balancer: { label: 'Load balancer' },
  ops: { label: 'Monitoring' },
} as const;
export type ShapeKind = keyof typeof SHAPES;
export const CARD = { width: 220, height: 132 };
const ICON = 36;
// Room between the cards of a starting diagram, over the positions written below
const SPREAD = 1.15;

/** One card at (x, y), with its name and, where there is one, how much it typically handles. */
export function shape(kind: ShapeKind, x: number, y: number, label: string = SHAPES[kind].label): { id: string; parts: Skeleton[] } {
  const id = nanoid();
  const rate = RATES[label];
  const groupIds = [nanoid()]; // so that the card and its icon move together
  const card: Skeleton = {
    id,
    type: 'rectangle',
    x,
    y,
    ...CARD,
    groupIds,
    strokeColor: CARD_EDGE,
    backgroundColor: CARD_FILL,
    fillStyle: 'solid',
    strokeWidth: 1,
    roughness: 0,
    roundness: { type: 3 },
    label: { text: rate ? `${label}\n${rate}` : label, fontSize: 20, fontFamily: FONT, strokeColor: INK, verticalAlign: 'bottom' },
  };
  const icon = {
    type: 'image' as const,
    x: x + (CARD.width - ICON) / 2,
    y: y + 8,
    width: ICON,
    height: ICON,
    groupIds,
    fileId: iconFile(kind, label, SHAPES[kind].label),
    status: 'saved' as const,
  };
  return { id, parts: [card, icon as unknown as Skeleton] };
}

type Template = {
  label: string;
  /** Name, kind, position, and a label of its own if the kind's isn't enough. */
  nodes: Record<string, [ShapeKind, number, number, string?]>;
  links: [from: string, to: string, label?: string][];
};

export const TEMPLATES = {
  shortener: {
    label: 'URL shortener',
    nodes: {
      client: ['client', 0, 135],
      balancer: ['balancer', 260, 120],
      api: ['server', 560, 135, 'API server'],
      cache: ['cache', 860, 0],
      db: ['database', 860, 280, 'Links'],
    },
    links: [['client', 'balancer'], ['balancer', 'api'], ['api', 'cache', 'read'], ['api', 'db', 'write']],
  },
  chat: {
    label: 'Chat app',
    nodes: {
      client: ['client', 0, 0],
      socket: ['server', 300, 0, 'WebSocket server'],
      queue: ['queue', 600, 0, 'Message queue'],
      worker: ['server', 940, 0, 'Delivery worker'],
      db: ['database', 300, 240, 'Messages'],
    },
    links: [['client', 'socket', 'send'], ['socket', 'queue'], ['queue', 'worker'], ['socket', 'db', 'save']],
  },
  feed: {
    label: 'News feed',
    nodes: {
      client: ['client', 0, 155],
      balancer: ['balancer', 260, 140],
      feed: ['server', 560, 0, 'Feed service'],
      post: ['server', 560, 310, 'Post service'],
      queue: ['queue', 840, 155, 'Fan-out queue'],
      cache: ['cache', 1160, 0, 'Feed cache'],
      db: ['database', 1160, 310, 'Posts'],
    },
    links: [['client', 'balancer'], ['balancer', 'feed', 'read'], ['balancer', 'post', 'write'], ['feed', 'cache'], ['post', 'db'], ['post', 'queue'], ['queue', 'cache']],
  },
} as const satisfies Record<string, Template>;
export type TemplateId = keyof typeof TEMPLATES;

/** A starting diagram with its top left corner at (left, top): the shapes, and the arrows attached to them. */
export function templateShapes(template: TemplateId, left: number, top: number): Skeleton[] {
  const { nodes, links } = TEMPLATES[template] as Template;
  const placed = new Map(
    Object.entries(nodes).map(([name, [kind, x, y, label]]) => {
      const { width, height } = CARD;
      const [at, down] = [left + x * SPREAD, top + y * SPREAD];
      return [name, { ...shape(kind, at, down, label), x: at + width / 2, y: down + height / 2, width, height }];
    }),
  );
  const arrows = links.map(([from, to, label]): Skeleton => {
    const a = placed.get(from)!;
    const b = placed.get(to)!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    // How far along the line from one middle to the other a shape's edge is, and a small gap
    const edge = ({ width, height }: typeof a) => Math.min(width / 2 / Math.abs(dx), height / 2 / Math.abs(dy)) + 6 / Math.hypot(dx, dy);
    const [out, back] = [edge(a), edge(b)];
    const [width, height] = [dx * (1 - out - back), dy * (1 - out - back)];
    return {
      type: 'arrow',
      x: a.x + dx * out,
      y: a.y + dy * out,
      width,
      height,
      // A soft S bend, unless the two are level or above one another
      points: (Math.abs(width) > 8 && Math.abs(height) > 8
        ? [[0, 0], [width * 0.3, height * 0.08], [width * 0.7, height * 0.92], [width, height]]
        : [[0, 0], [width, height]]) as any,
      roundness: { type: 2 as const },
      start: { id: a.id },
      end: { id: b.id },
      strokeColor: '#868e96',
      strokeWidth: 1,
      roughness: 0,
      ...(label && { label: { text: label, fontSize: 18, fontFamily: FONT, strokeColor: INK } }),
    };
  });
  return [...Array.from(placed.values()).flatMap(({ parts }) => parts), ...arrows];
}
