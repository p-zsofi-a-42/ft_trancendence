import { defineHandler } from "h3";
import { HTTPError } from "nitro";
import { and, desc, eq } from "drizzle-orm";
import { db, games, companies } from "@utils/db";
import { getUserId } from "@utils/user";

/*
 * Get the ongoing game the current user belongs to (the newest one if several).
 * Returns null when the user is not part of any ongoing game.
 */
export default defineHandler(async (event) => {
	const userId = getUserId(event);

	try {
		const [game] = await db
			.select({ idCode: games.idCode, status: games.status })
			.from(companies)
			.innerJoin(games, eq(companies.gameId, games.id))
			.where(
				and(
					eq(companies.userId, userId),
					eq(games.status, "ongoing"),
				),
			)
			.orderBy(desc(games.createdAt), desc(games.id))
			.limit(1);
		return game ?? null;
	} catch (error: any) {
		console.log(`Error at /api/game/ongoing.get: ${error.message}`);
		throw new HTTPError({ statusMessage: "failed to retrieve game", status: 500 });
	}
});
