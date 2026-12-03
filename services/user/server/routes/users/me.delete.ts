import { deleteOwnAccount } from '../../utils/delete';

// Permanently deletes the authenticated user's account after confirming the password (and TOTP when enabled).
export default defineEventHandler(async (event) => {
  const userId = await getServiceUserId(event);
  if (userId === null) {
    setResponseStatus(event, 401);
    return { message: 'Unauthorized' };
  }

  const { password, totpCode } = await readJsonBody(event);
  await deleteOwnAccount(event, userId, password, totpCode);
  return { message: 'Account deleted' };
});
