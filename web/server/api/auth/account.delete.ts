// Deletes the logged-in user's account. The session is cleared only after the user service confirms the deletion.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const body = (await readBody<{ password?: unknown; totpCode?: unknown }>(event)) ?? {}
  const result = await callUserService<{ message: string }>('/users/me', {
    method: 'DELETE',
    body: {
      password: body.password,
      totpCode: body.totpCode,
    },
    userId: user.id,
  })
  await clearUserSession(event)
  return result
})
