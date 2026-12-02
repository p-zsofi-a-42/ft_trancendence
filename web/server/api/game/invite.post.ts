// API endpoint to handle game invites
import { readBody } from "h3";
import type { ConversationEntry } from "#shared/types/chats";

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

  const chats = await callUserService<ConversationEntry[]>("/chats", {
    method: "GET",
    userId: user.id,
  });

  const chat = chats.find(
    (conversation) => String(conversation.friend_id) === input.friendId,
  );

  // if !chat, then create one 
  if (!chat) {
    const newChat = await callUserService<ConversationResult>('/chats', { body: { friend_id: input.friendId }, userId: user.id })
    if (!newChat?.id) {
      throw createError({
        statusCode: 500,
        statusMessage: "Failed to create chat",
      });
    }
    const message = `Join my foyer! Use code: ${input.gameCode}`;
    await callUserService<ChatMessage>(
      `/chats/${encodeURIComponent(newChat.id)}/messages`,
      {
        body: { body: message },
        userId: user.id,
      },
    );
    return { success: true };
  }

  const message = `Join my foyer! Use code: ${input.gameCode}`;

  await callUserService<ChatMessage>(
    `/chats/${encodeURIComponent(chat.id)}/messages`,
    {
      body: { body: message },
      userId: user.id,
    },
  );

  return { success: true };
});
