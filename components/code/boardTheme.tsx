'use client';

import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';

const KEY = 'whiteboard-theme';

/** Light or dark whiteboard: each person's own choice, remembered in their browser. Dark like the app at first. */
export function useBoardTheme() {
  // Only used by the boards, which never render on the server
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark'; // storage can be blocked
    }
  });
  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // then it lasts until the page is closed
    }
  }
  return [theme, toggle] as const;
}

export function ThemeButton({ theme, onToggle }: { theme: 'light' | 'dark'; onToggle: () => void }) {
  const label = theme === 'dark' ? 'Light mode' : 'Dark mode';
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      title={label}
      className={`pointer-events-auto flex size-9 shrink-0 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${
        theme === 'dark' ? 'bg-[#232329] text-[#e3e3e8] hover:bg-[#2e2e36]' : 'bg-[#ececf4] text-[#1b1b1f] hover:bg-[#e3e2fe]'
      }`}
    >
      {theme === 'dark' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
    </button>
  );
}

/** The classes of the panels beside the whiteboard. */
export const panelColors = (dark: boolean) => ({
  // In the dark, a soft blue-indigo that fades into the board, with faint glass-like edges
  panel: dark ? 'border-white/10 bg-gradient-to-b from-[#202746] to-[#0e1629] text-white [color-scheme:dark]' : 'border-[#cfd3f7] bg-[#eef0ff] text-[#0f1c34] [color-scheme:light]',
  field: dark ? 'border-white/10 bg-[#161d38]' : 'border-[#cfd3f7] bg-[#eef0ff]',
  hover: dark ? 'hover:bg-white/10' : 'hover:bg-[#dfe2ff]',
  card: dark ? 'border border-white/5 bg-white/5' : 'bg-white',
  heading: 'text-[13px] font-semibold uppercase tracking-wide',
});
