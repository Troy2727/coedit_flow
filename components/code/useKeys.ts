import { useEffect, useRef } from 'react';

/** Keys that work anywhere on the page, except while someone types or a dialog is open. */
export function useKeys(keys: Record<string, (shift: boolean) => void>) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });

  useEffect(() => {
    // Asked when the focus moves, because some browsers change their answer with the next key
    let cameByKeyboard = false;
    function onFocusIn({ target }: FocusEvent) {
      cameByKeyboard = (target as Element).matches(':focus-visible');
    }

    function onKeyDown(event: KeyboardEvent) {
      const { key, target, shiftKey } = event;
      const action = latest.current[key];
      if (!action || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!(target instanceof HTMLElement) || target.closest('input') || document.querySelector('[role=dialog]')) return;

      if (target.closest('button, a')) {
        // Someone who moves with the keyboard presses buttons with the space bar. After a click it plays or pauses.
        if (cameByKeyboard && key === ' ') return;
        if (!cameByKeyboard) target.blur();
      }
      event.preventDefault();
      if (key !== ' ' || !event.repeat) action(shiftKey);
    }

    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
