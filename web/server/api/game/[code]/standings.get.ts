import { defineEventHandler } from "h3";
import type { GameStandings, GameStandingsData } from "#shared/types/game";
import { User } from "#shared/types/auth";

/**
 * API handler to fetch the standings along with player information.
 */
export default defineEventHandler(async (event: any): Promise<GameStandings> => {
	const { user } = await requireUserSession(event);
	const gameCode = getRouterParam(event, "code");

	if (!gameCode)
		throw createError({ message: "Game code is required", status: 400 });
	// Fetch standings from the game service
	const results = await callGameService<GameStandingsData>(
		`/api/game/${gameCode}/standings`,
		{ method: "GET", userId: user.id }
	);
	// Fetch user information for the players in the game
	const users = await callUserService<Pick<User, "id" | "name">[]>(
		"/users/players", {
		method: "POST",
		userId: user.id,
		body: {
			userIds: results.companies.map(c => c.userId)
		}
	});
	// Map users by their ID for easy lookup
	const usersMap = new Map(users.map((u) => [Number(u.id), u]));
	return {
		...results,
		companies: results.companies.map((company) => ({
			...company,
			player: {
				id: company.userId,
				name: usersMap.get(company.userId)?.name ?? `Player ${company.userId}`,
			},
		})),
	};
});
