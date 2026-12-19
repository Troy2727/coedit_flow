import {
  Activity, AppWindow, ArrowLeftRight, ArrowRightLeft, Bell, BellRing, Bot, Boxes, BrickWall, CalendarClock, LineChart, Clock, Cloud,
  CloudCog, Cpu, Database, DatabaseZap, DoorOpen, FileStack, Gauge, GitBranch, Globe, KeyRound, Layers, Lock, type LucideIcon, Mail,
  MemoryStick, Monitor, MonitorSmartphone, Network, Plug, Radio, Route, ScrollText, Search, Server, ServerCog, Settings, Share2,
  ShieldCheck, Shuffle, SlidersHorizontal, Smartphone, Split, SquareTerminal, Timer, Trash2, Tv, UserCog, Waves, Webhook, Workflow, Zap,
} from 'lucide-react';

// A picture for each component in the whiteboard's side panel. Names without one get the group's plain box.
export const COMPONENT_ICONS: Record<string, LucideIcon> = {
  Client: Monitor, 'Web app': AppWindow, 'Mobile app': Smartphone, 'Desktop app': MonitorSmartphone, 'Admin panel': UserCog, 'IoT device': Cpu, 'Smart TV': Tv, 'Command line': SquareTerminal, 'Third-party app': Plug, Bot,
  'Load balancer': Split, 'API gateway': DoorOpen, 'Reverse proxy': ArrowLeftRight, 'Rate limiter': Gauge, Firewall: BrickWall, DNS: Globe, CDN: Cloud, WAF: ShieldCheck, VPN: Lock, 'Edge server': Network,
  Server, 'API server': ServerCog, 'Auth service': KeyRound, 'WebSocket server': ArrowRightLeft, Worker: Settings, 'Task scheduler': CalendarClock, 'Serverless function': CloudCog, 'Stream processor': Waves, 'Batch job': Boxes, 'Notification service': Bell,
  // Every kind of database and storage looks like a database; the name tells them apart
  Database, 'SQL database': Database, 'NoSQL database': Database, 'Key-value store': Database, 'Document database': Database, 'Graph database': Database, 'Time-series database': Database, 'Vector database': Database, 'Data warehouse': Database, 'Object storage': Database, 'File store': Database, 'Search index': Database,
  Cache: Zap, Redis: DatabaseZap, Memcached: MemoryStick, 'CDN cache': Cloud, 'Browser cache': AppWindow, 'In-memory cache': MemoryStick, 'Distributed cache': Network, 'Query cache': Search, 'Session store': Clock, 'Read replica cache': FileStack,
  Queue: Layers, 'Message queue': Mail, 'Pub/Sub': Radio, 'Kafka topic': ScrollText, 'Event bus': Shuffle, 'Event stream': Waves, 'Dead letter queue': Trash2, 'Task queue': Timer, 'Webhook queue': Webhook, 'Email queue': Mail,
  Monitoring: Activity, Logging: ScrollText, Tracing: Route, Alerting: BellRing, 'Service discovery': Search, 'Config service': SlidersHorizontal, 'Secrets vault': Lock, 'Distributed lock': KeyRound, 'Service mesh': Workflow, 'CI/CD pipeline': GitBranch,
};
