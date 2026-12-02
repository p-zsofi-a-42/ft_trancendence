import type { SocialActivity } from '#shared/types/friends'

// Marks the current user's friend events as seen
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  return callUserService<SocialActivity>('/social/seen', { userId: user.id })
})
