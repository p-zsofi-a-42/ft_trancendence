import { defineEventHandler, createError } from "h3";
import type { GameStats } from "#shared/types/game";

/**
 * API handler to fetch the KPI history of the user's own company.
 */
export default defineEventHandler(async (event: any): Promise<GameStats> => {
	const { user } = await requireUserSession(event);
	const gameCode = getRouterParam(event, "code");

	if (!gameCode)
		throw createError({ message: "Game code is required", status: 400 });
	return callGameService<GameStats>(
		`/api/game/${gameCode}/stats`,
		{ method: "GET", userId: user.id },
	);
});
