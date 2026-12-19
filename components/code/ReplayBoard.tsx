'use client';

import '@excalidraw/excalidraw/index.css';
import './DrawingBoard.css';

import { CaptureUpdateAction, Excalidraw, restoreElements } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { useEffect, useState } from 'react';
import { addIcons } from './boardFiles';
import { ThemeButton, useBoardTheme } from './boardTheme';

/** The whiteboard as it was at one moment of the replay. To look at, not to draw on. */
export default function ReplayBoard({ elements }: { elements: readonly OrderedExcalidrawElement[] }) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  const [ready, setReady] = useState(false); // see DrawingBoard
  const [theme, toggleTheme] = useBoardTheme();

  useEffect(() => {
    if (!api || !ready) return;
    const restored = restoreElements(elements, null);
    addIcons(api, restored);
    api.updateScene({ elements: restored, captureUpdate: CaptureUpdateAction.NEVER });
    const shown = restored.filter((element) => !element.isDeleted);
    if (shown.length) api.scrollToContent(shown, { fitToContent: true });
  }, [api, ready, elements]);

  return (
    <>
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
        theme={theme}
        viewModeEnabled
        zenModeEnabled
        validateEmbeddable={false}
        onChange={(_, appState) => {
          if (!appState.isLoading) setReady(true);
        }}
      />
      <div className="absolute right-3 top-3 z-10">
        <ThemeButton theme={theme} onToggle={toggleTheme} />
      </div>
    </>
  );
}
