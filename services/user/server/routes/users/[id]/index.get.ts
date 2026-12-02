import { and, or, eq } from 'drizzle-orm'

// Returns the public profile of a user. Only the user themselves and their friends may see it.
// Strangers, blocked users and unknown ids all get the same 404 so that ids cannot be probed.
export default defineEventHandler(async (event) => {
  const requesterId = await getServiceUserId(event)
  if (requesterId === null) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const id = getRouterParam(event, 'id') ?? ''
  if (!/^\d{1,15}$/.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid user ID' })
  }
  const targetId = Number(id)

  if (targetId !== requesterId) {
    const [friendship] = await db
      .select({ id: friendships.id })
      .from(friendships)
      .where(
        and(
          or(
            and(eq(friendships.requesterId, requesterId), eq(friendships.addresseeId, targetId)),
            and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, requesterId)),
          ),
          eq(friendships.status, 'accepted'),
        ),
      )
      .limit(1)
    const [blocked] = await db
      .select({ id: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, requesterId), eq(blocks.blockedId, targetId)),
          and(eq(blocks.blockerId, targetId), eq(blocks.blockedId, requesterId)),
        ),
      )
      .limit(1)
    if (!friendship || blocked) {
      throw createError({ statusCode: 404, statusMessage: 'User not found' })
    }
  }

  const [user] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1)
  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }
  return { id: String(user.id), name: user.name }
})
