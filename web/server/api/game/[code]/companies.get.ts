import { defineEventHandler } from "h3";
import { Company } from "#shared/types/game";

export default defineEventHandler(async (event: any): Promise<Company[]> => {
	const { user } = await requireUserSession(event);
	const gameCode = getRouterParam(event, "code");

	if (!gameCode)
		throw createError({ message: "Game code is required", status: 400 });

	return callGameService<Company[]>(`/api/game/${gameCode}/companies`, { method: "GET", userId: user.id });
});
