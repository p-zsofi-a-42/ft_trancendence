import type { SocialActivity } from '#shared/types/friends'

// Returns how many friend events the current user has not seen on the Social page yet
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  return callUserService<SocialActivity>('/social/activity', { method: 'GET', userId: user.id })
})
