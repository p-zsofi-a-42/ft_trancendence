import { defineHandler, getValidatedRouterParams } from "h3";
import { HTTPError } from "nitro";
import { asc, eq } from "drizzle-orm";
import { db, companies, rounds, roundResults } from "@utils/db";
import type { RoundResult } from "@utils/db";
import { codeParams, getGameByCode } from "@utils/game";

/*
 * Get the per-round history of every company in a finished game.
 * History index 0 is the start (seed capital). Index k is the locked state of round index k-1.
 */
export default defineHandler(async (event) => {
	const { code } = await getValidatedRouterParams(event, codeParams);
	const game = await getGameByCode(code);
	if (game.status !== "done")
		throw new HTTPError({ status: 409, statusMessage: "game is not finished" });
	// Fetch all companies for the game
	const comps = await db
		.select()
		.from(companies)
		.where(eq(companies.gameId, game.id));
	// Fetch all round results for the game
	const results = await db
		.select({ result: roundResults, roundIndex: rounds.index })
		.from(roundResults)
		.innerJoin(rounds, eq(roundResults.roundId, rounds.id))
		.where(eq(roundResults.gameId, game.id))
		.orderBy(asc(rounds.index));

	// Construct the per-company history from the round results
	return {
		idCode: game.idCode,
		nRounds: game.nRounds,
		seedCapital: game.seedCapital,
		companies: comps.map((comp) => {
			const rows = results.filter(({ result }) => result.companyId === comp.id);
			// The start point takes the starting values from the first round row, with the seed capital
			const first = rows[0]?.result;
			const start = first
				? [{ roundIndex: 0, ...metrics(first), capital: game.seedCapital }]
				: [];
			// The subsequent points are derived from the round results
			return {
				id: comp.id,
				userId: comp.userId,
				name: comp.name,
				color: comp.color,
				history: [
					...start,
					...rows.map(({ result, roundIndex }) => ({ roundIndex: roundIndex + 1, ...metrics(result) })),
				],
			};
		}),
	};
});

/**
 * Extract the relevant metrics from a round result.
 */
function metrics(result: RoundResult) {
	return {
		capital: result.capital,
		customers: result.customers,
		quality: result.quality,
		nDevelopers: result.nDevelopers,
		nSalespeople: result.nSalespeople,
		price: result.price,
		ownership: result.ownership,
	};
}
