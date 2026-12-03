import { defineHandler, getValidatedRouterParams } from "h3";
import { HTTPError } from "nitro";
import { and, asc, eq } from "drizzle-orm";
import { db, companies, rounds, roundResults } from "@utils/db";
import { getUserId } from "@utils/user";
import { codeParams, getGameByCode } from "@utils/game";
import { DEFAULTS } from "@core/params";

/*
 * Get the KPI history of the calling user's company for every completed round.
 * A result row holds the start state and decisions of its round, the next row holds the outcome of that round.
 * So a round counts as completed as soon as its successor row exists.
 */
export default defineHandler(async (event) => {
	const { code } = await getValidatedRouterParams(event, codeParams);
	const userId = getUserId(event);
	const game = await getGameByCode(code);

	const [company] = await db.select().from(companies)
		.where(and(eq(companies.gameId, game.id), eq(companies.userId, userId)));
	if (!company)
		throw new HTTPError({ status: 403, statusMessage: "not permitted" });

	const rows = await db
		.select({ result: roundResults, roundIndex: rounds.index })
		.from(roundResults)
		.innerJoin(rounds, eq(roundResults.roundId, rounds.id))
		.where(eq(roundResults.companyId, company.id))
		.orderBy(asc(rounds.index));

	return {
		idCode: game.idCode,
		color: company.color,
		rounds: rows.slice(1).map(({ result: after }, i) => {
			const { result: before, roundIndex } = rows[i]!;
			const revenue = after.customers * before.price * DEFAULTS.MONTHS;

			return {
				roundIndex,
				customers: after.customers,
				netCustomers: after.customers - before.customers,
				marketing: before.marketing,
				nSalespeople: before.nSalespeople,
				quality: after.quality,
				nDevelopers: before.nDevelopers,
				nSupport: before.nSupport,
				capital: after.capital,
				profit: after.capital - before.capital,
				revenue,
				price: before.price,
				valuation: after.customers * before.price * 12 * DEFAULTS.MULTIPLE,
			};
		}),
	};
});
