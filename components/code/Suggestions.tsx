import { Check, FilePenLine, ListChecks, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import Hint from '@/components/Hint';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MAX_SUGGESTION, openSuggestions, placesIn, suggestionsIn, type OpenSuggestion } from '@/lib/codeSuggestions';

/** Everything that waits for the host, kept in step with the code. */
export function useSuggestions(doc: Y.Doc) {
  const [suggestions, setSuggestions] = useState<OpenSuggestion[]>([]);
  useEffect(() => {
    const shared = [doc.getText('code'), suggestionsIn(doc), placesIn(doc)] as Y.AbstractType<any>[];
    const read = () => {
      const next = openSuggestions(doc);
      // Most typing changes nothing here
      setSuggestions((known) => (JSON.stringify(known) === JSON.stringify(next) ? known : next));
    };
    read();
    shared.forEach((type) => type.observe(read));
    return () => shared.forEach((type) => type.unobserve(read));
  }, [doc]);
  return suggestions;
}

export const toolButton =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-dark-350 px-3 text-[13px] font-medium text-blue-100 transition-colors hover:bg-dark-500 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 [@media(pointer:coarse)]:h-11';
export const panel = 'rounded-xl border-dark-500 bg-dark-350 p-4 text-white shadow-xl';

/** Opens with the selected code in it, ready to change. `onSuggest` returns what is wrong, if anything. */
export function SuggestButton({ getSelected, onSuggest, onDone }: {
  getSelected: () => string;
  onSuggest: (code: string) => string | undefined;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string>();

  function toggle(next: boolean) {
    setOpen(next);
    setProblem(undefined);
    if (next) setCode(getSelected());
  }

  function submit() {
    const wrong = onSuggest(code);
    setProblem(wrong);
    if (wrong) return;
    setOpen(false);
    onDone();
  }

  return (
    <Popover open={open} onOpenChange={toggle}>
      <Hint label="Suggest edit">
        <PopoverTrigger aria-label="Suggest edit" className={toolButton}>
          <FilePenLine className="size-4" aria-hidden />
          <span>Suggest<span className="max-[860px]:hidden"> edit</span></span>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="start" collisionPadding={12} className={`${panel} w-[min(480px,calc(100vw-32px))]`}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor="suggested-code" className="text-sm font-medium">Your suggestion</label>
          <textarea
            id="suggested-code"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setProblem(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                submit();
              }
            }}
            rows={Math.min(Math.max(code.split('\n').length, 3), 10)}
            maxLength={MAX_SUGGESTION}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-describedby="suggest-help"
            className="resize-none [scrollbar-color:#2E3D5B_transparent] [scrollbar-width:thin] rounded-lg border border-dark-500 bg-dark-200 px-3 py-2 font-code text-[13px] leading-6 [font-variant-ligatures:none] outline-none focus:border-blue-400 [@media(pointer:coarse)]:text-base"
          />
          <p id="suggest-help" className="text-[13px] text-blue-100">
            Select code first to change it, or put the cursor where new code should go. Empty the box to suggest deleting.
          </p>
          {problem && <p role="alert" className="text-[13px] text-amber-400">{problem}</p>}
          <Button type="submit" className="self-end bg-blue-500 px-4 hover:bg-blue-400">Suggest</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

type ListProps = {
  suggestions: OpenSuggestion[];
  me: string;
  isHost: boolean;
  canEdit: boolean;
  onClose: (id: string, status: 'accepted' | 'rejected' | 'withdrawn') => void;
  onShow: (suggestion: OpenSuggestion) => void;
};

/** On a phone the list opens from this button, so it doesn't cover the code. */
export function SuggestionsButton(props: ListProps) {
  const count = props.suggestions.length;
  const [open, setOpen] = useState(false);
  if (!count) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={`Suggestions (${count})`} className={`${toolButton} min-[861px]:hidden`}>
        <ListChecks className="size-4" aria-hidden />
        {count}
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className={`${panel} max-h-[60dvh] w-[min(360px,calc(100vw-32px))] overflow-y-auto`}>
        <SuggestionList
          {...props}
          onShow={(suggestion) => {
            setOpen(false);
            props.onShow(suggestion);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

const action =
  'flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-medium text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 disabled:opacity-50 [@media(pointer:coarse)]:h-11';

export function SuggestionList({ suggestions, me, isHost, canEdit, onClose, onShow }: ListProps) {
  return (
    <section aria-label="Suggestions">
      <h2 className="mb-3 text-[13px] font-semibold text-[#8598bf]">Suggestions ({suggestions.length})</h2>
      <ul className="flex flex-col gap-3">
        {suggestions.map((suggestion) => {
          const { id, by, name, before, after, outdated } = suggestion;
          return (
            <li key={id} className="rounded-xl bg-dark-200 p-3">
              <button
                type="button"
                onClick={() => onShow(suggestion)}
                className="w-full rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
              >
                <span className="text-[13px] font-medium text-white">{by === me ? 'You' : name}</span>
                <span className="mt-2 block max-h-40 overflow-auto font-code [scrollbar-color:#2E3D5B_transparent] [scrollbar-width:thin] text-xs leading-5 [font-variant-ligatures:none]">
                  {before && <del className="block whitespace-pre bg-red-500/15 px-1.5 text-red-300 no-underline">{before}</del>}
                  {after && <ins className="block whitespace-pre bg-green-500/15 px-1.5 text-green-300 no-underline">{after}</ins>}
                </span>
              </button>
              {outdated && <p className="mt-2 text-[13px] text-amber-400">The code has changed, so this no longer fits.</p>}
              {canEdit && isHost && (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    aria-label="Accept suggestion"
                    disabled={outdated}
                    onClick={() => onClose(id, 'accepted')}
                    className={`${action} bg-green-700 enabled:hover:bg-green-600`}
                  >
                    <Check className="size-4" aria-hidden /> Accept
                  </button>
                  <button
                    type="button"
                    aria-label="Reject suggestion"
                    onClick={() => onClose(id, 'rejected')}
                    className={`${action} bg-dark-400 hover:bg-dark-500`}
                  >
                    <X className="size-4" aria-hidden /> Reject
                  </button>
                </div>
              )}
              {canEdit && !isHost && (
                <div className="mt-3 flex items-center justify-between gap-2 text-[13px] text-blue-100">
                  Waiting for the host
                  {by === me && (
                    <button type="button" onClick={() => onClose(id, 'withdrawn')} className={`${action} bg-dark-400 hover:bg-dark-500`}>
                      <Undo2 className="size-4" aria-hidden /> Take back
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
