'use client';

import { ListItemNode, ListNode } from '@lexical/list';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { AutoFocusPlugin } from '@lexical/react/LexicalAutoFocusPlugin';
import { AutoLinkPlugin } from '@lexical/react/LexicalAutoLinkPlugin';
import { CheckListPlugin } from '@lexical/react/LexicalCheckListPlugin';
import { ClickableLinkPlugin } from '@lexical/react/LexicalClickableLinkPlugin';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode';
import { HorizontalRulePlugin } from '@lexical/react/LexicalHorizontalRulePlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { TabIndentationPlugin } from '@lexical/react/LexicalTabIndentationPlugin';
import { TablePlugin } from '@lexical/react/LexicalTablePlugin';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { TableCellNode, TableNode, TableRowNode } from '@lexical/table';
// The non-suspense hook: the suspense one throws when Liveblocks briefly denies a
// newly invited user (403) and crashes the page; this one reports it and retries.
import { useThreads } from '@liveblocks/react';
import {
  FloatingComposer,
  FloatingThreads,
  LiveblocksPlugin,
  liveblocksConfig,
  useIsEditorReady,
} from '@liveblocks/react-lexical';
import { History } from 'lucide-react';
import { useEffect, useState } from 'react';
import Comments from '../Comments';
import { DeleteModal } from '../DeleteModal';
import Hint from '../Hint';
import MakeCopyButton from '../MakeCopyButton';
import Loader from '../Loader';
import VersionHistory from '../VersionHistory';
import AiAssistant from './AiAssistant';
import { MARKDOWN_TRANSFORMERS } from './markdownTransformers';
import { ImageNode } from './nodes/ImageNode';
import { SuggestionNode } from './nodes/SuggestionNode';
import DocumentOutline from './plugins/DocumentOutline';
import ExportMenu from './plugins/ExportMenu';
import FindReplace from './plugins/FindReplace';
import CardPreview from './plugins/CardPreview';
import FloatingToolbarPlugin from './plugins/FloatingToolbarPlugin';
import theme from './plugins/Theme';
import ToolbarPlugin from './plugins/ToolbarPlugin';
import WordCount from './plugins/WordCount';
import { AUTO_LINK_MATCHERS, validateUrl } from './url';
import { useWriteAccess } from './useWriteAccess';

const NODES = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  LinkNode,
  AutoLinkNode,
  TableNode,
  TableRowNode,
  TableCellNode,
  ImageNode,
  SuggestionNode,
  HorizontalRuleNode,
];

interface EditorProps {
  roomId: string;
  currentUserType: UserType;
  isCreator: boolean;
  title: string;
  /** What the card on the home page shows now. */
  preview?: string;
  /** Offer the AI writing assistant (the server has an Anthropic API key). */
  aiEnabled?: boolean;
}

/** Lexical reads `editable` from its config only once; this passes on later changes. */
function EditablePlugin({ editable }: { editable: boolean }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => editor.setEditable(editable), [editor, editable]);
  return null;
}

/** The shared document: toolbar, Lexical editor synced through Liveblocks, comments and history. */
export function Editor({ roomId, currentUserType, isCreator, title, preview, aiEnabled = false }: EditorProps) {
  const isEditor = currentUserType === 'editor';
  const isCommenter = currentUserType === 'commenter';
  const access = useWriteAccess(currentUserType);
  const canEdit = access.canWrite && isEditor;
  // Viewers can read comments but not add any; Liveblocks would refuse them anyway
  const canComment = access.canComment && (isEditor || isCommenter);
  const ready = useIsEditorReady();
  const { threads = [] } = useThreads();
  const [historyOpen, setHistoryOpen] = useState(false);

  const config = liveblocksConfig({
    namespace: 'Editor', // kept: existing documents were created under this namespace
    nodes: NODES,
    theme,
    editable: canEdit,
    onError: (error: Error) => {
      // Rethrow so the error boundary shows it instead of Lexical silently dropping the update.
      console.error(error);
      throw error;
    },
  });

  return (
    <LexicalComposer initialConfig={config}>
      <EditablePlugin editable={canEdit} />
      <div className="editor-container size-full">
        <div className="toolbar-wrapper flex min-w-full justify-between">
          {/* Viewers and commenters get no toolbar: its buttons would only change their local copy. */}
          {canEdit ? (
            <ToolbarPlugin />
          ) : (
            <p role="status" className="self-center px-2 text-sm text-blue-100">
              {isEditor && 'Turning on your edit access. You can type in a moment.'}
              {isCommenter && !access.canComment && 'Turning on your comment access. You can comment in a moment.'}
            </p>
          )}
          <div className="flex items-center gap-1">
            {canEdit && aiEnabled && <AiAssistant roomId={roomId} />}
            <FindReplace canEdit={canEdit} />
            <WordCount />
            <ExportMenu title={title} />
            <MakeCopyButton roomId={roomId} />
            {canEdit && (
              <Hint label="Version history">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-blue-100 hover:bg-dark-300"
                  aria-label="Version history"
                >
                  <History className="size-5" />
                  <span className="hidden min-[1360px]:inline">History</span>
                </button>
              </Hint>
            )}
            {isCreator && <DeleteModal roomId={roomId} />}
          </div>
        </div>

        <div className="editor-wrapper flex flex-col items-center justify-start">
          {ready ? (
            <>
              <DocumentOutline />
              <div className="editor-inner relative mb-5 h-fit min-h-[1100px] w-full max-w-[800px] shadow-md lg:mb-10">
                <RichTextPlugin
                  contentEditable={<ContentEditable className="editor-input h-full" />}
                  placeholder={<div className="editor-placeholder">Start writing...</div>}
                  ErrorBoundary={LexicalErrorBoundary}
                />
                {canEdit && <FloatingToolbarPlugin />}
                {canEdit && <CardPreview roomId={roomId} isCreator={isCreator} saved={preview} />}
                <HistoryPlugin />
                <AutoFocusPlugin />
                <ListPlugin />
                <CheckListPlugin />
                <TabIndentationPlugin />
                <TablePlugin />
                <HorizontalRulePlugin />
                <LinkPlugin validateUrl={validateUrl} />
                <AutoLinkPlugin matchers={AUTO_LINK_MATCHERS} />
                {/* Editors open links from the link popover; viewers can click them directly. */}
                <ClickableLinkPlugin disabled={canEdit} newTab />
                <MarkdownShortcutPlugin transformers={MARKDOWN_TRANSFORMERS} />
              </div>
            </>
          ) : (
            <Loader />
          )}

          <LiveblocksPlugin>
            <FloatingComposer className="w-[350px]" />
            <FloatingThreads threads={threads} />
            <Comments canResolveSuggestions={canEdit} canComment={canComment} canResolveAny={canEdit} />
            {canEdit && <VersionHistory roomId={roomId} open={historyOpen} onOpenChange={setHistoryOpen} />}
          </LiveblocksPlugin>
        </div>
      </div>
    </LexicalComposer>
  );
}
