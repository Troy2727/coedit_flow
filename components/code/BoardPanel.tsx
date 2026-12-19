'use client';

import { ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState } from 'react';
import { colorOf, COMPONENT_GROUPS } from '@/lib/boardComponents';
import type { ShapeKind } from '@/lib/boardShapes';
import { COMPONENT_ICONS } from './boardIcons';
import { panelColors } from './boardTheme';

/** To the left of the whiteboard: the components to build a design from. */
export default function BoardPanel({ dark, onAdd }: { dark: boolean; onAdd: (kind: ShapeKind, name: string) => void }) {
  const [open, setOpen] = useState(true);
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const groups = COMPONENT_GROUPS.map(({ label, items }) => ({ label, items: items.filter(({ name }) => name.toLowerCase().includes(wanted)) })).filter(({ items }) => items.length);

  const { panel, field, hover, heading } = panelColors(dark);
  const toggle = (
    <button type="button" aria-label={open ? 'Hide the side panel' : 'Show the side panel'} aria-expanded={open} className={`rounded-md p-1.5 ${hover}`} onClick={() => setOpen(!open)}>
      {open ? <PanelLeftClose className="size-4" aria-hidden /> : <PanelLeftOpen className="size-4" aria-hidden />}
    </button>
  );

  if (!open) return <aside aria-label="Components panel" className={`border-r p-1 ${panel}`}>{toggle}</aside>;

  return (
    <aside aria-label="Components panel" className={`flex w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r p-3 text-[15px] max-[640px]:w-48 ${panel}`}>
      <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <h2 className={heading}>Components</h2>
            {toggle}
          </div>
          <input type="search" aria-label="Search components" placeholder="Search..." className={`rounded-md border px-2 py-1.5 ${field}`} value={search} onChange={(event) => setSearch(event.target.value)} />
          {groups.map(({ label, items }) => (
            // Searching opens every group with a match
            <details key={`${label}${wanted && ' found'}`} open={!!wanted || label === 'Clients'} className="group">
              <summary className={`flex cursor-pointer list-none items-center gap-1 rounded-md px-1 py-1.5 font-semibold ${hover}`}>
                <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
                {label}
                <span className="ml-auto text-[13px] font-normal">{items.length}</span>
              </summary>
              {items.map(({ name, kind }) => {
                const Icon = COMPONENT_ICONS[name];
                const color = colorOf(name)[dark ? 'dark' : 'light'];
                return (
                  <button key={name} type="button" className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${hover}`} onClick={() => onAdd(kind, name)}>
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border" style={{ color, backgroundColor: `${color}1f`, borderColor: `${color}4d` }}>
                      <Icon className="size-[18px]" aria-hidden />
                    </span>
                    {name}
                  </button>
                );
              })}
            </details>
          ))}
          {!groups.length && <p className="opacity-70">No component has that name.</p>}
        </section>
    </aside>
  );
}
