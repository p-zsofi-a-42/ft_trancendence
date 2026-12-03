// Returns the public profile of a user. The user service only allows it for the user themselves and their friends.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^\d{1,15}$/.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid user ID' })
  }
  return callUserService<{ id: string; name: string }>(`/users/${id}`, { method: 'GET', userId: user.id })
})
