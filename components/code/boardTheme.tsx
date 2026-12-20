'use client';

import { useState } from 'react';
import './ThemeSwitch.css';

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

/** The delay and the time of one turn, in seconds, of each swirl behind the switch. */
const SWIRLS = [[0, 25], [0.15, 15.9], [0.53, 26.4], [0.45, 17.8], [1.6, 19.2], [1.6, 29.2], [1.6, 20.2]];

/** A switch between the dark board and the light one. */
export function ThemeButton({ theme, onToggle }: { theme: 'light' | 'dark'; onToggle: () => void }) {
  return (
    <label className="theme-switch" title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
      <input type="checkbox" role="switch" aria-label="Light mode" checked={theme === 'light'} onChange={onToggle} />
      <span className="light" />
      {SWIRLS.map(([delay, turn]) => (
        <span key={turn} className="gradient-layer" style={{ animationDelay: `${delay}s`, animationDuration: `${turn}s` }} />
      ))}
      <span className="gradient-btn">
        <span className="toggle-knob" />
      </span>
      <span className="text-overlay" aria-hidden>
        <span className="toggle-off">DARK</span>
        <span className="toggle-on">LIGHT</span>
      </span>
    </label>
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
