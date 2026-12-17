import { $convertToMarkdownString } from '@lexical/markdown';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { Download } from 'lucide-react';
import { useState } from 'react';

import Hint from '@/components/Hint';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MARKDOWN_TRANSFORMERS } from '../markdownTransformers';
import { $readBlocks, buildWordFile } from './wordExport';

const toFileName = (title: string) => (title.trim() || 'Untitled').replace(/[\\/:*?"<>|]+/g, '-');

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export default function ExportMenu({ title }: { title: string }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState<'idle' | 'making' | 'failed'>('idle');

  const downloadMarkdown = () => {
    const markdown = editor.getEditorState().read(() => $convertToMarkdownString(MARKDOWN_TRANSFORMERS));
    save(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${toFileName(title)}.md`);
    setOpen(false);
  };

  const downloadWord = async () => {
    setWord('making');
    try {
      const blocks = editor.getEditorState().read(() => $readBlocks(editor));
      save(await buildWordFile(blocks, title.trim() || 'Untitled'), `${toFileName(title)}.docx`);
      setWord('idle');
      setOpen(false);
    } catch (error) {
      console.error(error);
      setWord('failed');
    }
  };

  // Print styles in globals.css hide the app chrome, so "Save as PDF" gets just the document.
  const printToPdf = () => {
    setOpen(false);
    setTimeout(() => window.print(), 0);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label="Download" className="min-[1360px]:hidden">
        <PopoverTrigger asChild>
          <button
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-blue-100 hover:bg-dark-300"
            aria-label="Download"
          >
            <Download className="size-5" />
            <span className="hidden min-[1360px]:inline">Download</span>
          </button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="end" className="w-56 border-dark-400 bg-dark-200 p-1 text-white">
        <button onClick={printToPdf} className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-dark-400">
          PDF document (.pdf)
        </button>
        <button
          onClick={downloadWord}
          disabled={word === 'making'}
          className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-dark-400 disabled:opacity-60"
        >
          {word === 'making' ? 'Making the Word file…' : word === 'failed' ? 'Word failed. Try again' : 'Word document (.docx)'}
        </button>
        <button onClick={downloadMarkdown} className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-dark-400">
          Markdown (.md)
        </button>
      </PopoverContent>
    </Popover>
  );
}
