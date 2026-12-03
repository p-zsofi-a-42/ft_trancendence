// API endpoint to handle game invites
import type { ChatMessage, ConversationResult } from "#shared/types/chats";

/**
 * POST /api/game/invite
 * Body: { friendId: string }
 * Requires user session
 @brief asks for the chatId, and sends a link to invite the friend to the game
 */
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event);
  const input = await readBody(event);

  if (typeof input?.friendId !== "string" 
    || !/^\d+$/.test(input.friendId)
    || typeof input?.gameCode !== "string"
    ||!/^[A-Za-z0-9]{6,12}$/.test(input.gameCode)) 
  {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid friend ID or foyer code",
    });
  }

  // Creates the conversation, or returns the existing one, so friends never messaged before work too
  const chat = await callUserService<ConversationResult>("/chats", {
    body: { id: input.friendId },
    userId: user.id,
  });

  await callUserService<ChatMessage>(
    `/chats/${encodeURIComponent(chat.id)}/messages`,
    {
      body: { body: `Join my foyer! Use code: ${input.gameCode}` },
      userId: user.id,
    },
  );

  return { success: true };
});
