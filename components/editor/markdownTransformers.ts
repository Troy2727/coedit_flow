import {
  CHECK_LIST,
  type ElementTransformer,
  HEADING,
  LINK,
  ORDERED_LIST,
  QUOTE,
  TEXT_FORMAT_TRANSFORMERS,
  UNORDERED_LIST,
} from '@lexical/markdown';
import {
  $createHorizontalRuleNode,
  $isHorizontalRuleNode,
  HorizontalRuleNode,
} from '@lexical/react/LexicalHorizontalRuleNode';

/**
 * A horizontal line as `---`, `***` or `___`. Copied from Lexical's example editor
 * (lexical-playground v0.35.0, src/plugins/MarkdownTransformers/index.ts).
 * Copyright (c) Meta Platforms, Inc. and affiliates. MIT license.
 */
const HR: ElementTransformer = {
  dependencies: [HorizontalRuleNode],
  export: (node) => ($isHorizontalRuleNode(node) ? '***' : null),
  regExp: /^(---|\*\*\*|___)\s?$/,
  replace: (parentNode, _1, _2, isImport) => {
    const line = $createHorizontalRuleNode();
    if (isImport || parentNode.getNextSibling() != null) {
      parentNode.replace(line);
    } else {
      parentNode.insertBefore(line);
    }
    line.selectNext();
  },
  type: 'element',
};

// Only transformers whose nodes are registered in Editor.tsx.
// CHECK_LIST must come before UNORDERED_LIST so "- [ ] " isn't read as a bullet.
export const MARKDOWN_TRANSFORMERS = [
  HR,
  HEADING,
  QUOTE,
  CHECK_LIST,
  UNORDERED_LIST,
  ORDERED_LIST,
  ...TEXT_FORMAT_TRANSFORMERS,
  LINK,
];
