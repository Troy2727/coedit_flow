'use client';

import { Lightbulb, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import { PROBLEMS, type ProblemId } from '@/lib/designProblems';
import { panelColors } from './boardTheme';

/** The problem everyone here picked, kept in the session like the drawing. */
function useProblem(doc: Y.Doc) {
  const [problem, setProblem] = useState<ProblemId>();
  useEffect(() => {
    const map = doc.getMap<string>('board');
    const read = () => {
      const id = map.get('problem');
      setProblem(id && Object.hasOwn(PROBLEMS, id) ? (id as ProblemId) : undefined);
    };
    read();
    map.observe(read);
    return () => map.unobserve(read);
  }, [doc]);
  const pick = (id: string) => doc.getMap<string>('board').set('problem', id);
  return [problem, pick] as const;
}

/** To the right of the whiteboard: the problem being designed, with its numbers. */
export default function ProblemPanel({ doc, canEdit, dark }: { doc: Y.Doc; canEdit: boolean; dark: boolean }) {
  // Closed at first on a narrow window, where the board needs the room
  const [open, setOpen] = useState(() => window.innerWidth >= 1200);
  const [problem, pick] = useProblem(doc);
  const chosen = problem && PROBLEMS[problem];

  const { panel, field, hover, heading, card } = panelColors(dark);
  const toggle = (
    <button type="button" aria-label={open ? 'Hide the problem' : 'Show the problem'} aria-expanded={open} className={`rounded-md p-1.5 ${hover}`} onClick={() => setOpen(!open)}>
      {open ? <PanelRightClose className="size-4" aria-hidden /> : <PanelRightOpen className="size-4" aria-hidden />}
    </button>
  );

  if (!open) return <aside aria-label="Problem panel" className={`border-l p-1 ${panel}`}>{toggle}</aside>;

  return (
    <aside aria-label="Problem panel" className={`flex w-64 shrink-0 flex-col gap-4 overflow-y-auto border-l p-3 text-[15px] ${panel}`}>
      <div className="flex items-center justify-between">
        <h2 className={heading}>Problem</h2>
        {toggle}
      </div>
      {canEdit && (
        <select aria-label="Problem" className={`rounded-md border px-2 py-1.5 ${field}`} value={problem ?? ''} onChange={(event) => pick(event.target.value)}>
          <option value="">No problem picked</option>
          {Object.entries(PROBLEMS).map(([id, { label }]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      )}
      {chosen ? (
        <>
          {!canEdit && <p className="font-semibold">{chosen.label}</p>}
          <p>{chosen.ask}</p>
          <dl className="flex flex-col gap-1">
            {chosen.stats.map(([name, value]) => (
              <div key={name} className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 ${card}`}>
                <dt className="opacity-80">{name}</dt>
                <dd className="font-code font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {(['requirements', 'constraints'] as const).map((list) => (
            <section key={list}>
              <h3 className={`${heading} mb-1`}>{list}</h3>
              <ul className="list-disc space-y-1 pl-4">
                {chosen[list].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ))}
          <section className="flex flex-col gap-1">
            <h3 className={heading}>Hints</h3>
            {/* Closed until asked for, so that they don't give the answer away */}
            {chosen.hints.map(([title, text]) => (
              <details key={`${problem} ${title}`} className={`rounded-md px-2 py-1.5 ${card}`}>
                <summary className="flex cursor-pointer list-none items-center gap-2">
                  <Lightbulb className="size-4 shrink-0 text-[#e8a317]" aria-hidden />
                  {title}
                </summary>
                <p className="mt-1">{text}</p>
              </details>
            ))}
          </section>
        </>
      ) : (
        <p className="opacity-70">{canEdit ? 'Pick one to show everyone what to design.' : 'No problem picked yet.'}</p>
      )}
    </aside>
  );
}
