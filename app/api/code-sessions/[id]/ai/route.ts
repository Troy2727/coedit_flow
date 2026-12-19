import Anthropic from '@anthropic-ai/sdk';
import { aiAssistantEnabled, AiUnavailable, takeAiRequest } from '@/lib/ai';
import { runCodeAiAction } from '@/lib/codeAi';
import { CODE_AI_ACTIONS, CODE_AI_LANGUAGES, type CodeAiAction, type CodeAiLanguage, MAX_AI_CODE, MAX_AI_QUESTION, MAX_AI_RUN_OUTPUT } from '@/lib/codeAiOptions';
import { findSession, readPass } from '@/lib/codeSessions';

// Claude can take a while on a long piece of code
export const maxDuration = 60;

// Per minute: each person has the writing assistant's limit, and a whole session this many
const SESSION_LIMIT = 30;

const reply = (text: string, status = 200) =>
  new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/**
 * The AI coding assistant in a code session. The caller shows who they are with the same pass that
 * opens the live connection (Authorization: Bearer), so hosts, invited people and guests from a
 * join link are all checked the same way. Takes JSON { action, language, code, wholeFile?,
 * question?, runOutput? } and answers with plain text, or with a message to show when it fails.
 * For 'design', `code` is the whiteboard in words and `question` is optional.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!aiAssistantEnabled) return reply('The AI assistant is not turned on.', 404);
  const { id } = await params;

  const person = readPass(id, request.headers.get('Authorization')?.replace(/^Bearer /, ''));
  if (!person) return reply('Your access to this session has run out. Try again.', 401);
  if (person.role === 'viewer') return reply('People who can only watch cannot use the AI assistant.', 403);

  const room = await findSession(id);
  if (!room) return reply('This session does not exist any more.', 404);
  if (room.metadata.ended) return reply('This session has ended.', 403);
  if (person.role !== 'owner' && room.metadata.ai !== 'on') {
    return reply('The host has not turned on AI for everyone in this session.', 403);
  }

  const body = Object(await request.json().catch(() => null));
  const { action, language, code, wholeFile, question, runOutput } = body;
  if (!CODE_AI_ACTIONS.includes(action) || typeof language !== 'string' || !Object.hasOwn(CODE_AI_LANGUAGES, language)) {
    return reply('That request is not one the assistant understands.', 400);
  }
  const isDesign = action === 'design';
  if (typeof code !== 'string' || !code.trim()) return reply(isDesign ? 'Draw something first.' : 'Write some code first.', 400);
  if (code.length > MAX_AI_CODE) {
    return reply(isDesign ? 'That design is too big to review.' : `Select at most ${MAX_AI_CODE.toLocaleString('en-US')} characters of code at a time.`, 413);
  }
  if (action === 'ask' && (typeof question !== 'string' || !question.trim())) return reply('Type a question first.', 400);
  if (typeof question === 'string' && question.length > MAX_AI_QUESTION) {
    return reply(`Ask in at most ${MAX_AI_QUESTION.toLocaleString('en-US')} characters.`, 413);
  }

  // Their own limit first, so one person at their limit doesn't use up the session's
  if (!takeAiRequest(`code-person:${id}:${person.user}`) || !takeAiRequest(`code-session:${id}`, SESSION_LIMIT)) {
    return reply('Too many requests. Wait a minute and try again.', 429);
  }

  try {
    return reply(
      await runCodeAiAction({
        action: action as CodeAiAction,
        language: language as CodeAiLanguage,
        code,
        wholeFile: wholeFile === true,
        question: (action === 'ask' || isDesign) && typeof question === 'string' ? question.trim() || undefined : undefined,
        runOutput: typeof runOutput === 'string' && runOutput.trim() ? runOutput.slice(0, MAX_AI_RUN_OUTPUT) : undefined,
      }),
    );
  } catch (error) {
    if (error instanceof AiUnavailable) return reply(error.message, 422);
    if (error instanceof Anthropic.RateLimitError) return reply('The AI assistant is busy. Try again in a minute.', 503);
    console.log(`Could not run the AI coding assistant: ${error}`);
    return reply('The AI assistant is not available right now. Try again later.', 502);
  }
}
