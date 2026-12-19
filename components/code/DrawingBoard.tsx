'use client';

import '@excalidraw/excalidraw/index.css';
import './DrawingBoard.css';

import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  Excalidraw,
  MainMenu,
  reconcileElements,
  restoreElements,
  WelcomeScreen,
} from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { Collaborator, ExcalidrawImperativeAPI, SocketId } from '@excalidraw/excalidraw/types';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import { CARD, shape, SHAPES, type ShapeKind, TEMPLATES, templateShapes, type TemplateId } from '@/lib/boardShapes';
import { colorOf, COMPONENT_GROUPS } from '@/lib/boardComponents';
import type { Host } from '@/lib/codeSessions';
import { drawingIn, sharedElements, shareElements } from '@/lib/drawing';
import { faceOf } from '../Avatar';
import { addIcons, iconUrl } from './boardFiles';
import BoardPanel from './BoardPanel';
import { ThemeButton, useBoardTheme } from './boardTheme';
import ProblemPanel from './ProblemPanel';

// A line being drawn changes many times a second, and the server keeps every change it gets
const SHARE_EVERY = 300;

const templates = Object.entries(TEMPLATES) as [TemplateId, (typeof TEMPLATES)[TemplateId]][];

// The Library panel: one of each basic kind, then everything that does networking, computing or messaging
const inLibrary = COMPONENT_GROUPS.filter(({ label }) => ['Networking', 'Compute', 'Messaging'].includes(label)).flatMap(({ items }) => items);
const libraryItems = [
  ...(['client', 'database', 'cache', 'ops'] as const).map((kind) => ({ kind, name: SHAPES[kind].label })),
  ...inLibrary,
];

const libraryShapes = () =>
  libraryItems.map(({ kind, name }) => ({
    id: name,
    status: 'unpublished' as const,
    created: 1,
    name,
    elements: convertToExcalidrawElements(shape(kind, 0, 0, name).parts, { regenerateIds: false }),
  }));

/** Excalidraw draws its Library previews without pictures, so the icons are laid over them, in order. */
const libraryIcons = (dark: boolean) =>
  libraryItems
    .map(
      ({ name: label }, i) =>
        `.excalidraw .library-menu-items-container__grid > :nth-child(${i + 1}) .library-unit__dragger::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: url("${iconUrl(label, colorOf(label)[dark ? 'dark' : 'light'])}") center 9px / 30px no-repeat; }`,
    )
    .join('\n');

/** The session's drawing board, shared with everyone like the code. */
export default function DrawingBoard({ doc, presence, host, canEdit }: { doc: Y.Doc; presence: Awareness; host: Host; canEdit: boolean }) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  // Whatever we hand the board while it is still loading, it throws away
  const [ready, setReady] = useState(false);
  const [theme, toggleTheme] = useBoardTheme();
  const board = useRef<HTMLDivElement>(null);
  const latest = useRef<readonly OrderedExcalidrawElement[]>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mine = useRef({}); // marks our own writes, so they don't come back to us
  const editable = useRef(canEdit);
  editable.current = canEdit;

  function share() {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!latest.current || !editable.current) return;
    if (!shareElements(doc, latest.current, mine.current)) {
      toast('That shape is too big to share. Draw it in smaller parts.', { id: 'drawing-too-big' });
    }
  }

  /** Puts a starting diagram next to whatever is there, as something undo can take back. */
  function start(template: TemplateId) {
    if (!api) return;
    const all = api.getSceneElementsIncludingDeleted();
    const there = all.filter((element) => !element.isDeleted);
    const left = there.length ? Math.max(...there.map(({ x, width }) => x + width)) + 120 : 0;
    const top = there.length ? Math.min(...there.map(({ y }) => y)) : 0;
    const added = convertToExcalidrawElements(templateShapes(template, left, top), { regenerateIds: false });
    api.updateScene({ elements: [...all, ...added], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    // Not zoomed out so far that the names can't be read; a wide diagram is moved around instead
    api.scrollToContent(added, { fitToViewport: true, viewportZoomFactor: 0.95, minZoom: 0.85, maxZoom: 1 });
  }

  /** Excalidraw's tool buttons only turn a tool on. Clicked again, they now go back to the normal pointer. */
  function toolOff(target: EventTarget) {
    const button = (target as Element).closest('[data-testid^="toolbar-"]');
    const tool = button?.getAttribute('data-testid')?.slice('toolbar-'.length);
    const active = api?.getAppState().activeTool.type;
    // The laser has two buttons, one of them named apart. Asked before Excalidraw handles the click, and undone after it has.
    if (tool && active !== 'selection' && active === (tool === 'LaserPointer' ? 'laser' : tool)) {
      setTimeout(() => api?.setActiveTool({ type: 'selection' }));
    }
  }

  /**
   * The board hears Delete, undo and the other shortcuts only while it has the keyboard. A click on
   * a button in a side panel takes it away, so it is handed back.
   */
  function keepKeys(target: EventTarget) {
    if (!(target as Element).closest('aside button, aside summary')) return;
    board.current?.querySelector<HTMLElement>('.excalidraw-container')?.focus({ preventScroll: true });
  }

  /** A component in the middle of the view, or in the nearest free place around it. */
  function add(kind: ShapeKind, name: string) {
    if (!api) return;
    const all = api.getSceneElementsIncludingDeleted();
    const { width, height, scrollX, scrollY, zoom } = api.getAppState();
    const size = CARD;
    const middleX = width / 2 / zoom.value - scrollX - size.width / 2;
    const middleY = height / 2 / zoom.value - scrollY - size.height / 2;
    const there = all.filter((element) => !element.isDeleted);
    let x = middleX;
    let y = middleY;
    // Three across: the middle, its right, its left, then the next row down
    for (let i = 1; there.some((e) => e.x < x + size.width && x < e.x + e.width && e.y < y + size.height && y < e.y + e.height); i++) {
      x = middleX + [0, 1, -1][i % 3] * 260;
      y = middleY + Math.floor(i / 3) * 160;
    }
    const added = convertToExcalidrawElements(shape(kind, x, y, name).parts, { regenerateIds: false });
    api.updateScene({ elements: [...all, ...added], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }

  useEffect(() => {
    if (!api || !ready) return;
    const shapes = libraryShapes();
    addIcons(api, shapes.flatMap(({ elements }) => elements));
    void api.updateLibrary({ libraryItems: shapes, merge: false });
  }, [api, ready]);

  useEffect(() => {
    if (!api || !ready) return;
    const show = () => {
      const local = api.getSceneElementsIncludingDeleted();
      const remote = restoreElements(sharedElements(doc), null);
      api.updateScene({
        elements: reconcileElements(local, remote as unknown as Parameters<typeof reconcileElements>[1], api.getAppState()),
        captureUpdate: CaptureUpdateAction.NEVER, // undo is only for our own changes
      });
    };
    const onChange = (_: unknown, transaction: Y.Transaction) => {
      if (transaction.origin !== mine.current) show();
    };
    const map = drawingIn(doc);
    show();
    map.observe(onChange);
    return () => map.unobserve(onChange);
  }, [api, ready, doc]);

  // The others, with their faces and where they are pointing
  useEffect(() => {
    if (!api || !ready) return;
    const show = () => {
      const collaborators = new Map<SocketId, Collaborator>();
      presence.getStates().forEach(({ user, pointer }, id) => {
        if (id === presence.clientID || !user) return;
        collaborators.set(String(id) as SocketId, {
          id: user.id, // one circle for the same person in two tabs
          username: user.name,
          color: { background: user.color, stroke: user.color },
          avatarUrl: faceOf(user.color, user.id === host.id ? host.photo : undefined),
          pointer,
        });
      });
      api.updateScene({ collaborators });
    };
    show();
    presence.on('change', show);
    return () => {
      presence.off('change', show);
      presence.setLocalStateField('pointer', null);
    };
  }, [api, ready, presence, host]);

  // What was drawn just before the board closed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => share(), []);

  return (
    <div className="flex size-full" onClick={(event) => keepKeys(event.target)}>
      <style>{libraryIcons(theme === 'dark')}</style>
      {canEdit && <BoardPanel dark={theme === 'dark'} onAdd={add} />}
      <div ref={board} className="board-dots relative min-w-0 flex-1" onClickCapture={(event) => toolOff(event.target)}>
        <Excalidraw
          excalidrawAPI={setApi}
          // The board's color comes from DrawingBoard.css, so that it matches the app
          initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
          theme={theme}
          viewModeEnabled={!canEdit}
          validateEmbeddable={false}
          isCollaborating
          renderTopRightUI={() => <ThemeButton theme={theme} onToggle={toggleTheme} />}
          onPointerUpdate={({ pointer }) => presence.setLocalStateField('pointer', pointer)}
          onChange={(elements, appState) => {
            if (!appState.isLoading) setReady(true);
            // Frames and canvas search are left out, and each can be reached with a key too
            if (appState.activeTool.type === 'frame') api?.setActiveTool({ type: 'selection' });
            if (appState.openSidebar?.tab === 'search') api?.updateScene({ appState: { openSidebar: null } });
            // Resetting the canvas brings back Excalidraw's own background
        if (appState.viewBackgroundColor !== 'transparent') api?.updateScene({ appState: { viewBackgroundColor: 'transparent' } });
        // The dots behind the drawing move and zoom with it
        const { scrollX, scrollY, zoom } = appState;
        board.current?.style.setProperty('--dot-gap', `${24 * zoom.value}px`);
        board.current?.style.setProperty('--dot-at', `${scrollX * zoom.value}px ${scrollY * zoom.value}px`);
        if (api) addIcons(api, elements);
        latest.current = elements;
            timer.current ??= setTimeout(share, SHARE_EVERY);
          }}
          UIOptions={{
            // Opening a file would replace the drawing only here, and the background isn't shared
            canvasActions: { loadScene: false, export: false, saveToActiveFile: false, toggleTheme: false, changeViewBackgroundColor: false },
            tools: { image: false },
          }}
        >
          {/* The same menu and hints as on excalidraw.com, without its logo and account links */}
          <MainMenu>
            {canEdit && (
              <>
                <MainMenu.Group title="Start from a design">
                  {templates.map(([id, { label }]) => (
                    <MainMenu.Item key={id} onSelect={() => start(id)}>
                      {label}
                    </MainMenu.Item>
                  ))}
                </MainMenu.Group>
                <MainMenu.Separator />
              </>
            )}
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.Help />
            <MainMenu.DefaultItems.ClearCanvas />
          </MainMenu>
          <WelcomeScreen>
            <WelcomeScreen.Hints.MenuHint />
            <WelcomeScreen.Hints.ToolbarHint />
            <WelcomeScreen.Hints.HelpHint />
            <WelcomeScreen.Center>
              <WelcomeScreen.Center.Heading>Sketch the design together. Everyone here sees it.</WelcomeScreen.Center.Heading>
              <WelcomeScreen.Center.Menu>
                {canEdit &&
                  templates.map(([id, { label }]) => (
                    <WelcomeScreen.Center.MenuItem key={id} onSelect={() => start(id)}>
                      Start from: {label}
                    </WelcomeScreen.Center.MenuItem>
                  ))}
                <WelcomeScreen.Center.MenuItemHelp />
              </WelcomeScreen.Center.Menu>
            </WelcomeScreen.Center>
          </WelcomeScreen>
        </Excalidraw>
      </div>
      <ProblemPanel doc={doc} canEdit={canEdit} dark={theme === 'dark'} />
    </div>
  );
}
