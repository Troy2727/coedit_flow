import type { ShapeKind } from './boardShapes';

const KINDS = ['client', 'server', 'database', 'cache', 'queue', 'balancer', 'ops'];

// Every component in the whiteboard's side panel. Each is drawn as one of the basic shapes, with its own name.

const of = (kind: ShapeKind, ...names: string[]) => names.map((name) => ({ name, kind }));

export const COMPONENT_GROUPS = [
  {
    label: 'Clients',
    items: of('client', 'Client', 'Web app', 'Mobile app', 'Desktop app', 'Admin panel', 'IoT device', 'Smart TV', 'Command line', 'Third-party app', 'Bot'),
  },
  {
    label: 'Networking',
    items: [
      ...of('balancer', 'Load balancer', 'API gateway', 'Reverse proxy', 'Rate limiter', 'Firewall'),
      ...of('balancer', 'DNS', 'CDN', 'WAF', 'VPN', 'Edge server'),
    ],
  },
  {
    label: 'Compute',
    items: of('server', 'Server', 'API server', 'Auth service', 'WebSocket server', 'Worker', 'Task scheduler', 'Serverless function', 'Stream processor', 'Batch job', 'Notification service'),
  },
  {
    label: 'Databases and storage',
    items: of('database', 'Database', 'SQL database', 'NoSQL database', 'Key-value store', 'Document database', 'Graph database', 'Time-series database', 'Vector database', 'Data warehouse', 'Object storage', 'File store', 'Search index'),
  },
  {
    label: 'Caches',
    items: of('cache', 'Cache', 'Redis', 'Memcached', 'CDN cache', 'Browser cache', 'In-memory cache', 'Distributed cache', 'Query cache', 'Session store', 'Read replica cache'),
  },
  {
    label: 'Messaging',
    items: of('queue', 'Queue', 'Message queue', 'Pub/Sub', 'Kafka topic', 'Event bus', 'Event stream', 'Dead letter queue', 'Task queue', 'Webhook queue', 'Email queue'),
  },
  {
    label: 'Operations',
    items: of('ops', 'Monitoring', 'Logging', 'Tracing', 'Alerting', 'Service discovery', 'Config service', 'Secrets vault', 'Distributed lock', 'Service mesh', 'CI/CD pipeline'),
  },
];

/** Rough figures for how much one of these handles, shown on its card. Anyone can edit them on the board. */
export const RATES: Record<string, string> = {
  'Load balancer': '1M req/s', 'API gateway': '50k req/s', 'Reverse proxy': '100k req/s', 'Rate limiter': '80k req/s', DNS: '100k req/s', CDN: '500k req/s',
  Server: '5k req/s', 'API server': '5k req/s', 'Feed service': '5k req/s', 'Post service': '5k req/s', 'Auth service': '10k req/s', 'WebSocket server': '50k conns',
  'SQL database': '10k qps', 'NoSQL database': '50k qps', 'Key-value store': '100k qps', 'Object storage': '25k req/s', 'Search index': '20k qps', 'Data warehouse': '50 qps',
  Cache: '100k qps', Redis: '100k qps', Memcached: '200k qps',
  Queue: '100k msg/s', 'Message queue': '100k msg/s', 'Pub/Sub': '200k msg/s', 'Kafka topic': '1M msg/s', 'Fan-out queue': '100k msg/s',
};

const NAMES = new Set(COMPONENT_GROUPS.flatMap(({ items }) => items.map(({ name }) => name)));
/** The file id of a card's icon. A card named something else gets its kind's usual icon, `usual`. */
export const iconFile = (kind: ShapeKind, name: string, usual: string) => `icon:${kind}:${NAMES.has(name) ? name : usual}`;

/** What a file id asks for, or nothing if it isn't one of our icons. */
export function iconOf(fileId: string): { kind: ShapeKind; name: string } | undefined {
  const [tag, kind, name] = fileId.split(':');
  return tag === 'icon' && KINDS.includes(kind) && NAMES.has(name) ? { kind: kind as ShapeKind, name } : undefined;
}

// Icon colors say what a component does. `light` is also what the board is given: its dark theme
// lightens it by itself. Each list is one color.
const COLORED: [color: { light: string; dark: string }, names: string[]][] = [
  // apps and servers
  [{ light: '#1769d2', dark: '#4f9cff' }, ['Client', 'Web app', 'Mobile app', 'Desktop app', 'Smart TV', 'Server', 'API server', 'WebSocket server', 'Worker', 'Serverless function', 'Batch job']],
  // network and traffic
  [{ light: '#0c7c99', dark: '#22d3ee' }, ['Load balancer', 'API gateway', 'Reverse proxy', 'DNS', 'CDN', 'Edge server', 'Service discovery', 'Service mesh', 'Command line', 'IoT device']],
  // security and identity
  [{ light: '#7048e8', dark: '#a78bfa' }, ['Admin panel', 'WAF', 'VPN', 'Auth service', 'Secrets vault', 'Distributed lock', 'Config service']],
  // people, the outside world and scheduled work
  [{ light: '#c2255c', dark: '#f472b6' }, ['Third-party app', 'Bot', 'Notification service', 'Task scheduler', 'Email queue', 'Webhook queue', 'Tracing']],
  // stored data
  [{ light: '#a87000', dark: '#fbbf24' }, ['Database', 'SQL database', 'NoSQL database', 'Key-value store', 'Document database', 'Graph database', 'Time-series database', 'Vector database', 'Data warehouse', 'Object storage', 'File store', 'Search index', 'Logging']],
  // fast copies, and things that hold traffic back
  [{ light: '#c2560c', dark: '#fb923c' }, ['Cache', 'Redis', 'Memcached', 'CDN cache', 'Browser cache', 'In-memory cache', 'Distributed cache', 'Query cache', 'Session store', 'Read replica cache', 'Rate limiter']],
  // messages that flow, and health
  [{ light: '#0b8a68', dark: '#34d399' }, ['Queue', 'Message queue', 'Pub/Sub', 'Kafka topic', 'Event bus', 'Event stream', 'Task queue', 'Stream processor', 'Monitoring', 'CI/CD pipeline']],
  // only for what blocks, fails or is thrown away
  [{ light: '#d12f2f', dark: '#f87171' }, ['Firewall', 'Dead letter queue', 'Alerting']],
];
const COLORS = new Map(COLORED.flatMap(([color, names]) => names.map((name) => [name, color] as const)));
export const colorOf = (name: string) => COLORS.get(name) ?? COLORED[0][0];
