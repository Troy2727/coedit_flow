import { $isLinkNode } from '@lexical/link';
import { $isListItemNode, $isListNode, type ListType } from '@lexical/list';
import { $isHeadingNode, $isQuoteNode } from '@lexical/rich-text';
import { getStyleObjectFromCSS } from '@lexical/selection';
import { $isTableCellNode, $isTableNode, $isTableRowNode, TableCellHeaderStates } from '@lexical/table';
import {
  $getRoot,
  $isElementNode,
  $isLineBreakNode,
  $isTextNode,
  type ElementFormatType,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';

import { $isImageNode } from '../nodes/ImageNode';
import { $isSuggestionNode } from '../nodes/SuggestionNode';

// ---------- Step 1: read the document into plain blocks (inside a Lexical read)

type Suggestion = { kind: 'insert' | 'delete'; author: string; date: string };

type Run =
  | {
      type: 'text';
      text: string;
      format: number; // Lexical's bitmask: 1 bold, 2 italic, 4 strikethrough, 8 underline, 16 code, 32 sub, 64 super
      style: Record<string, string>;
      link?: string;
      suggestion?: Suggestion;
    }
  | { type: 'break' }
  | { type: 'image'; src: string; alt: string };

type Paragraph = {
  type: 'paragraph';
  heading?: number;
  quote?: boolean;
  list?: { kind: ListType; level: number; checked?: boolean };
  align: ElementFormatType;
  indent: number;
  runs: Run[];
};

type Block = Paragraph | { type: 'table'; rows: { header: boolean; paragraphs: Paragraph[] }[][] } | { type: 'rule' };

const SAFE_LINK = /^(https?:|mailto:)/i;

/** The address of an image as shown on screen: uploaded images only get one once they are rendered. */
function imageSource(editor: LexicalEditor, node: LexicalNode, src: string) {
  const shown = editor.getElementByKey(node.getKey())?.querySelector('img')?.currentSrc;
  return shown || (/^https?:/i.test(src) ? src : '');
}

function $runs(editor: LexicalEditor, parent: ElementNode, link?: string, suggestion?: Suggestion): Run[] {
  const runs: Run[] = [];
  for (const node of parent.getChildren()) {
    if ($isTextNode(node)) {
      runs.push({ type: 'text', text: node.getTextContent(), format: node.getFormat(), style: getStyleObjectFromCSS(node.getStyle()), link, suggestion });
    } else if ($isLineBreakNode(node)) {
      runs.push({ type: 'break' });
    } else if ($isImageNode(node)) {
      const { src, altText } = node.exportJSON();
      runs.push({ type: 'image', src: imageSource(editor, node, src), alt: altText });
    } else if ($isLinkNode(node)) {
      const url = node.getURL();
      runs.push(...$runs(editor, node, SAFE_LINK.test(url) ? url : undefined, suggestion));
    } else if ($isSuggestionNode(node)) {
      const { kind, authorName, createdAt } = node.exportJSON();
      runs.push(...$runs(editor, node, link, { kind, author: authorName || 'Someone', date: new Date(createdAt).toISOString() }));
    } else if ($isElementNode(node)) {
      runs.push(...$runs(editor, node, link, suggestion));
    }
  }
  return runs;
}

function $paragraph(editor: LexicalEditor, node: ElementNode, extra: Partial<Paragraph> = {}): Paragraph {
  return { type: 'paragraph', align: node.getFormatType(), indent: node.getIndent(), runs: $runs(editor, node), ...extra };
}

function $listItems(editor: LexicalEditor, list: ElementNode, level: number): Paragraph[] {
  if (!$isListNode(list)) return [];
  const kind = list.getListType();
  const items: Paragraph[] = [];
  for (const item of list.getChildren()) {
    if (!$isListItemNode(item)) continue;
    const nested = item.getChildren().filter($isListNode);
    if (nested.length > 0 && nested.length === item.getChildrenSize()) {
      // An item that only holds a nested list is how Lexical indents one
      nested.forEach((child) => items.push(...$listItems(editor, child, level + 1)));
      continue;
    }
    items.push($paragraph(editor, item, { list: { kind, level, checked: kind === 'check' ? !!item.getChecked() : undefined } }));
  }
  return items;
}

/** The document as blocks: paragraphs, headings, list items, tables and lines. */
export function $readBlocks(editor: LexicalEditor): Block[] {
  const blocks: Block[] = [];
  for (const node of $getRoot().getChildren()) {
    if (node.getType() === 'horizontalrule') {
      blocks.push({ type: 'rule' });
    } else if ($isHeadingNode(node)) {
      blocks.push($paragraph(editor, node, { heading: Number(node.getTag().slice(1)) }));
    } else if ($isQuoteNode(node)) {
      blocks.push($paragraph(editor, node, { quote: true }));
    } else if ($isListNode(node)) {
      blocks.push(...$listItems(editor, node, 0));
    } else if ($isTableNode(node)) {
      blocks.push({
        type: 'table',
        rows: node.getChildren().filter($isTableRowNode).map((row) =>
          row.getChildren().filter($isTableCellNode).map((cell) => ({
            header: cell.getHeaderStyles() !== TableCellHeaderStates.NO_STATUS,
            paragraphs: cell.getChildren().filter($isElementNode).map((child) => $paragraph(editor, child)),
          })),
        ),
      });
    } else if ($isImageNode(node)) {
      const { src, altText } = node.exportJSON();
      blocks.push({ type: 'paragraph', align: '', indent: 0, runs: [{ type: 'image', src: imageSource(editor, node, src), alt: altText }] });
    } else if ($isElementNode(node)) {
      blocks.push($paragraph(editor, node));
    }
  }
  return blocks;
}

// ---------- Step 2: turn the blocks into a .docx file (loads the docx library only now)

const PAGE_WIDTH_PX = 600; // the text width of a Letter or A4 page, roughly

/** An image as PNG with its size, or null when it cannot be read (e.g. its server does not allow it). */
async function loadImage(src: string): Promise<{ data: ArrayBuffer; width: number; height: number } | null> {
  if (!src) return null;
  try {
    const response = await fetch(src, { mode: 'cors' });
    if (!response.ok) return null;
    // Word takes PNG, so every picture (JPEG, GIF, WebP, SVG...) is redrawn as one.
    const url = URL.createObjectURL(await response.blob());
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const width = image.naturalWidth || 300;
      const height = image.naturalHeight || 150;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')!.drawImage(image, 0, 0, width, height);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!png) return null;
      const scale = Math.min(1, PAGE_WIDTH_PX / width);
      return { data: await png.arrayBuffer(), width: Math.round(width * scale), height: Math.round(height * scale) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/** '#e06666' or 'rgb(224, 102, 102)' as 'E06666', which is what Word wants. */
function hexColor(css: string | undefined): string | undefined {
  if (!css) return undefined;
  const hex = css.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
    return digits.toUpperCase();
  }
  const rgb = css.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  return rgb ? rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase() : undefined;
}

/** Builds the Word file for a document. Call with the blocks from $readBlocks. */
export async function buildWordFile(blocks: Block[], title: string): Promise<Blob> {
  const docx = await import('docx');
  const {
    AlignmentType,
    BorderStyle,
    DeletedTextRun,
    Document,
    ExternalHyperlink,
    HeadingLevel,
    ImageRun,
    InsertedTextRun,
    LevelFormat,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx;

  const images = new Map<string, Awaited<ReturnType<typeof loadImage>>>();
  const sources = blocks.flatMap((block) =>
    block.type === 'paragraph' ? block.runs : block.type === 'table' ? block.rows.flat().flatMap((cell) => cell.paragraphs.flatMap((p) => p.runs)) : [],
  );
  await Promise.all(
    sources.map(async (run) => {
      if (run.type !== 'image' || images.has(run.src)) return;
      images.set(run.src, null); // claimed, so the same picture is fetched once
      images.set(run.src, await loadImage(run.src));
    }),
  );

  let revision = 0;
  const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
  const ALIGN: Partial<Record<ElementFormatType, (typeof AlignmentType)[keyof typeof AlignmentType]>> = {
    left: AlignmentType.LEFT,
    start: AlignmentType.LEFT,
    center: AlignmentType.CENTER,
    right: AlignmentType.RIGHT,
    end: AlignmentType.RIGHT,
    justify: AlignmentType.JUSTIFIED,
  };

  const textRun = (run: Extract<Run, { type: 'text' }>) => {
    const size = parseFloat(run.style['font-size'] ?? '');
    const fill = hexColor(run.style['background-color']);
    const options = {
      text: run.text,
      bold: (run.format & 1) !== 0 || undefined,
      italics: (run.format & 2) !== 0 || undefined,
      strike: (run.format & 4) !== 0 || undefined,
      underline: (run.format & 8) !== 0 || run.link ? {} : undefined,
      subScript: (run.format & 32) !== 0 || undefined,
      superScript: (run.format & 64) !== 0 || undefined,
      font: run.format & 16 ? 'Consolas' : run.style['font-family'],
      size: size > 0 ? Math.round(size * 1.5) : undefined, // px to half-points
      color: hexColor(run.style.color) ?? (run.link ? '1155CC' : undefined),
      shading: fill ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined,
    };
    if (run.suggestion) {
      const change = { id: ++revision, author: run.suggestion.author, date: run.suggestion.date };
      return run.suggestion.kind === 'insert'
        ? new InsertedTextRun({ ...options, ...change })
        : new DeletedTextRun({ ...options, ...change });
    }
    return new TextRun(options);
  };

  const children = (runs: Run[]) =>
    runs.map((run) => {
      if (run.type === 'break') return new TextRun({ break: 1 });
      if (run.type === 'image') {
        const image = images.get(run.src);
        if (!image) return new TextRun({ text: `[image${run.alt ? `: ${run.alt}` : ''}]`, italics: true });
        return new ImageRun({ type: 'png', data: image.data, transformation: { width: image.width, height: image.height }, altText: { name: run.alt, description: run.alt, title: run.alt } });
      }
      const text = textRun(run);
      return run.link && !run.suggestion ? new ExternalHyperlink({ link: run.link, children: [text] }) : text;
    });

  const paragraph = (p: Paragraph) => {
    const runs = p.list?.kind === 'check' ? [{ type: 'text' as const, text: p.list.checked ? '☑ ' : '☐ ', format: 0, style: {} }, ...p.runs] : p.runs;
    return new Paragraph({
      children: children(runs),
      heading: p.heading ? HEADINGS[p.heading - 1] : undefined,
      alignment: ALIGN[p.align],
      indent: p.indent > 0 ? { left: 720 * p.indent } : p.quote ? { left: 360 } : undefined,
      border: p.quote ? { left: { style: BorderStyle.SINGLE, size: 18, color: '999999', space: 12 } } : undefined,
      bullet: p.list && p.list.kind !== 'number' ? { level: p.list.level } : undefined,
      numbering: p.list?.kind === 'number' ? { reference: 'numbers', level: p.list.level } : undefined,
    });
  };

  const body = blocks.map((block) => {
    if (block.type === 'rule') {
      return new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } } });
    }
    if (block.type === 'table') {
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: block.rows.map(
          (cells) =>
            new TableRow({
              children: cells.map(
                (cell) =>
                  new TableCell({
                    children: cell.paragraphs.length > 0 ? cell.paragraphs.map(paragraph) : [new Paragraph('')],
                    shading: cell.header ? { type: ShadingType.CLEAR, fill: 'EEEEEE', color: 'auto' } : undefined,
                  }),
              ),
            }),
        ),
      });
    }
    return paragraph(block);
  });

  const document = new Document({
    title,
    creator: 'LiveDocs',
    // Close to a Google Docs download: Arial 11, a little space after each paragraph, sized headings
    styles: {
      default: {
        document: { run: { font: 'Arial', size: 22 }, paragraph: { spacing: { after: 120 } } },
        heading1: { run: { font: 'Arial', size: 40, bold: true }, paragraph: { spacing: { before: 400, after: 120 } } },
        heading2: { run: { font: 'Arial', size: 32, bold: true }, paragraph: { spacing: { before: 360, after: 120 } } },
        heading3: { run: { font: 'Arial', size: 28, bold: true }, paragraph: { spacing: { before: 320, after: 80 } } },
      },
    },
    numbering: {
      config: [
        {
          reference: 'numbers',
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children: body }],
  });
  return Packer.toBlob(document);
}
