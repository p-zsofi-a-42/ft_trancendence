import { defineHandler, getValidatedRouterParams } from "h3";
import { HTTPError } from "nitro";
import { and, asc, eq } from "drizzle-orm";
import { db, companies, rounds, roundResults } from "@utils/db";
import { codeParams, getGameByCode } from "@utils/game";
import { getUserId } from "@utils/user";
import { DEFAULTS } from "@core/params";

/*
 * Public standings of a running (or finished) game for its players.
 * History index k is the state at the start of round k (index 0 is the start of the game),
 * i.e. the outcome of round k - 1. Only public metrics are exposed, never the decisions
 * (employees, marketing) of a round. The price of the round in progress is a live decision,
 * so it is replaced by the price of the last closed round.
 */
export default defineHandler(async (event) => {
	const { code } = await getValidatedRouterParams(event, codeParams);
	const userId = getUserId(event);
	const game = await getGameByCode(code);
	if (game.status === "created")
		throw new HTTPError({ status: 409, statusMessage: "game has not started" });

	const comps = await db.select().from(companies).where(eq(companies.gameId, game.id));
	if (!comps.some((c) => c.userId === userId))
		throw new HTTPError({ status: 403, statusMessage: "not a player of this game" });

	const rows = await db
		.select({ result: roundResults, roundIndex: rounds.index })
		.from(roundResults)
		.innerJoin(rounds, eq(roundResults.roundId, rounds.id))
		.where(and(eq(roundResults.gameId, game.id)))
		.orderBy(asc(rounds.index));

	return {
		idCode: game.idCode,
		nRounds: game.nRounds,
		seedCapital: game.seedCapital,
		companies: comps.map((comp) => {
			let publicPrice = DEFAULTS.PRICE;
			const history = rows
				.filter(({ result }) => result.companyId === comp.id)
				.map(({ result, roundIndex }) => {
					const price = result.locked ? result.price : publicPrice;
					if (result.locked) publicPrice = result.price;
					return {
						roundIndex,
						capital: result.capital,
						customers: result.customers,
						quality: result.quality,
						price,
						valuation: result.customers * price * 12 * DEFAULTS.MULTIPLE,
					};
				});
			return {
				id: comp.id,
				userId: comp.userId,
				name: comp.name,
				color: comp.color,
				history,
			};
		}),
	};
});
