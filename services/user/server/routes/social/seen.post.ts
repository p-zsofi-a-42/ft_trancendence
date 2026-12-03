import { and, eq, isNull } from 'drizzle-orm'

// Marks all of the authenticated user's pending social events as seen
export default defineEventHandler(async (event) => {
  const userId = await getServiceUserId(event)
  if (userId === null) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  await db
    .update(socialEvents)
    .set({ seenAt: new Date() })
    .where(and(eq(socialEvents.userId, userId), isNull(socialEvents.seenAt)))

  return { unseen: 0 }
})
