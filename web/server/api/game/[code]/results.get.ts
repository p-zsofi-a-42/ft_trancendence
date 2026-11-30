import { defineEventHandler } from "h3";
import type { GameResults, GameResultsData } from "#shared/types/game";
import { User } from "#shared/types/auth";

export default defineEventHandler(async (event: any): Promise<GameResults> => {
	const gameCode = getRouterParam(event, "code");

	if (!gameCode)
		throw createError({ message: "Game code is required", status: 400 });
	const results = await callGameService<GameResultsData>(
		`/api/game/${gameCode}/results`,
		{ method: "GET" }
	);
	const users = await callUserService<User[]>(
		"/users/players", {
		method: "POST",
		body: {
			userIds: results.companies.map(c => c.userId)
		}
	});
	const usersMap = new Map(users.map((u: User) => [Number(u.id), u]));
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
