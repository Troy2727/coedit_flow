import Anthropic from '@anthropic-ai/sdk';
import { currentUser } from '@clerk/nextjs/server';
import { LiveblocksError } from '@liveblocks/node';
import { aiAssistantEnabled, AiUnavailable, runAiAction, takeAiRequest } from '@/lib/ai';
import { AI_ACTIONS, AI_LANGUAGES, type AiAction, type AiLanguage, MAX_AI_INPUT } from '@/lib/aiOptions';
import { liveblocks } from '@/lib/liveblocks';

// Claude can take a while on a long selection
export const maxDuration = 60;

const reply = (text: string, status = 200) =>
  new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/**
 * The AI writing assistant: improves, summarizes, or translates text someone selected in a
 * document they can edit. Takes JSON { roomId, action, text, language? } and answers with the
 * result as plain text, or with a message to show the person when it fails.
 */
export async function POST(request: Request) {
  if (!aiAssistantEnabled) return reply('The AI assistant is not turned on.', 404);

  const user = await currentUser();
  if (!user) return reply('You are not signed in.', 401);
  const email = user.emailAddresses[0].emailAddress;

  const { roomId, action, text, language = 'English' } = Object(await request.json().catch(() => null));
  if (typeof roomId !== 'string' || !AI_ACTIONS.includes(action) || !AI_LANGUAGES.includes(language)) {
    return reply('That request is not one the assistant understands.', 400);
  }
  if (typeof text !== 'string' || !text.trim()) return reply('Select some text first.', 400);
  if (text.length > MAX_AI_INPUT) {
    return reply(`Select at most ${MAX_AI_INPUT.toLocaleString('en-US')} characters at a time.`, 413);
  }

  // Same rule as everywhere else: editing needs write access, given directly or through link sharing.
  const room = await liveblocks.getRoom(roomId).catch((error) => {
    if (error instanceof LiveblocksError && error.status === 404) return undefined;
    throw error;
  });
  const access = room && ((room.usersAccesses[email] ?? room.defaultAccesses) as string[]);
  if (!room || room.metadata.kind === 'code' || !access?.includes('room:write')) {
    return reply('Only people who can edit this document can use the AI assistant.', 403);
  }

  if (!takeAiRequest(user.id)) return reply('Too many requests. Wait a minute and try again.', 429);

  try {
    return reply(await runAiAction(action as AiAction, text, language as AiLanguage));
  } catch (error) {
    if (error instanceof AiUnavailable) return reply(error.message, 422);
    if (error instanceof Anthropic.RateLimitError) return reply('The AI assistant is busy. Try again in a minute.', 503);
    console.log(`Could not run the AI assistant: ${error}`);
    return reply('The AI assistant is not available right now. Try again later.', 502);
  }
}
