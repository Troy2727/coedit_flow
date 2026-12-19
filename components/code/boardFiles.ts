import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { colorOf, iconOf } from '@/lib/boardComponents';
import { COMPONENT_ICONS } from './boardIcons';

/** A component's icon on a tinted square, as a picture's address. */
export function iconUrl(name: string, color: string) {
  const svg = renderToStaticMarkup(
    createElement(
      'svg',
      { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 40 40', width: 80, height: 80 },
      createElement('rect', { x: 1, y: 1, width: 38, height: 38, rx: 10, fill: color, fillOpacity: 0.12, stroke: color, strokeOpacity: 0.3 }),
      createElement(COMPONENT_ICONS[name], { color, size: 22, x: 9, y: 9 }),
    ),
  );
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

/**
 * Draws the icons the cards on the board ask for. Only an icon's name is shared (in its file id),
 * and each browser makes the picture itself, so no files travel between people.
 */
export function addIcons(api: ExcalidrawImperativeAPI, elements: readonly { type: string; fileId?: string | null }[]) {
  const have = api.getFiles();
  const missing = new Map<string, Parameters<ExcalidrawImperativeAPI['addFiles']>[0][number]>();
  for (const { type, fileId } of elements) {
    const icon = type === 'image' && fileId && !have[fileId] ? iconOf(fileId) : undefined;
    if (!icon) continue;
    missing.set(fileId!, {
      id: fileId,
      mimeType: 'image/svg+xml',
      // In the light color: the dark theme lightens it along with the rest of the card
      dataURL: iconUrl(icon.name, colorOf(icon.name).light),
      created: 1,
    } as Parameters<ExcalidrawImperativeAPI['addFiles']>[0][number]);
  }
  if (missing.size) api.addFiles(Array.from(missing.values()));
}
