import { signWsTicket } from "~~/server/utils/wsTicket"

// Returns a WebSocket ticket (JWT) for the current user to access the chat conversation.
// The ticket is only issued to a member of the conversation: the user service answers 404 to anyone else.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const conversationId = getRouterParam(event, 'id') ?? ''
  if (!/^\d{1,18}$/.test(conversationId))
    throw createError({ statusCode: 400, statusMessage: 'Invalid conversation ID' })
  await callUserService(`/chats/${conversationId}/messages?limit=1`, { method: 'GET', userId: Number(user.id) })
  return { ticket: await signWsTicket(user.id, 'chat', conversationId) }
})