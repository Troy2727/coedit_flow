import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { questions, type Question } from '@/lib/questions';

type Props = {
  /** Whether picking would throw away code or tests that are there now. */
  hasWork: () => boolean;
  onPick: (question: Question) => void;
};

/** The host's ready-made problems. Picking one fills the editor and the tests for everyone. */
export default function QuestionPicker({ hasWork, onPick }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [asking, setAsking] = useState<string>();

  function pick(question: Question) {
    if (asking !== question.id && hasWork()) return setAsking(question.id);
    onPick(question);
    setIsOpen(false);
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        setAsking(undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button className="h-8 shrink-0 gap-1.5 rounded-lg bg-dark-350 px-3 text-[13px] font-medium text-blue-100 hover:bg-dark-500 hover:text-white [@media(pointer:coarse)]:h-11">
          <BookOpen className="size-4" aria-hidden />
          Questions
        </Button>
      </DialogTrigger>
      <DialogContent className="shad-dialog max-w-xl">
        <DialogHeader>
          <DialogTitle>Questions</DialogTitle>
          <DialogDescription>
            A question puts its task, starter code and tests in the session, in the language you have chosen. The notes below are only shown to you.
          </DialogDescription>
        </DialogHeader>
        <ul className="mt-2 flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
          {questions.map((question) => (
            <li key={question.id} className="flex flex-col gap-2 rounded-lg bg-dark-350 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {question.title} <span className="ml-1 text-xs font-normal text-blue-100/70">{question.level}</span>
                </p>
                <p className="mt-0.5 text-xs text-blue-100/70">{question.approach}</p>
                {asking === question.id && (
                  <p role="alert" className="mt-1 text-xs text-amber-400">This replaces the code and tests that are there now.</p>
                )}
              </div>
              <Button onClick={() => pick(question)} aria-label={`${asking === question.id ? 'Replace with' : 'Use'} ${question.title}`} className="gradient-blue h-9 shrink-0 px-4 transition hover:drop-shadow-[0_0_7px_rgba(61,139,255,0.8)] focus-visible:drop-shadow-[0_0_7px_rgba(61,139,255,0.8)]">
                {asking === question.id ? 'Replace' : 'Use'}
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
