import { inArray } from "drizzle-orm";

const MAX_PLAYERS = 50;

// Public profile data for a list of user ids (used for game lobbies). Only id and name are
// returned: never the credential columns (password_hash, totp_secret) or the email.
export default defineEventHandler(async (event) => {
	if ((await getServiceUserId(event)) === null) {
		setResponseStatus(event, 401);
		return { message: "Unauthorized" };
	}
	const { userIds } = await readJsonBody(event);
	if (!Array.isArray(userIds) || userIds.length > MAX_PLAYERS
		|| !userIds.every((id) => Number.isSafeInteger(id) && id > 0))
	{
		setResponseStatus(event, 400);
		return { message: "Invalid user ids" };
	}
	if (userIds.length === 0)
		return [];

	return db
		.select({ id: users.id, name: users.name })
		.from(users)
		.where(inArray(users.id, userIds as number[]));
});
