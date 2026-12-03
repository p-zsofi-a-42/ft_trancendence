import { and, count, eq, isNull } from 'drizzle-orm'

// @Returns the number of friend events the authenticated user has not seen on the Social page yet
export default defineEventHandler(async (event) => {
  const userId = await getServiceUserId(event)
  if (userId === null) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const [row] = await db
    .select({ unseen: count() })
    .from(socialEvents)
    .where(and(eq(socialEvents.userId, userId), isNull(socialEvents.seenAt)))

  return { unseen: row?.unseen ?? 0 }
})
