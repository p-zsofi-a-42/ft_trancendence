import { defineHandler, getValidatedRouterParams, readValidatedBody } from "h3";
import { HTTPError } from "nitro";
import { and, eq } from "drizzle-orm";
import { db, roundResults, companies } from "@utils/db";
import { getUserId } from "@utils/user";
import type { Company, RoundResult } from "@utils/types";
import z from "zod";

export const routerParams = z.object({
	id: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
	game: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
});

export default defineHandler(async (event): Promise<RoundResult> => {
	const { id, game } = await getValidatedRouterParams(event, routerParams);
	const userId = getUserId(event);
	let company: Company, results: RoundResult;

	try {
		await db.transaction(async (tx) => {
			[company] = await tx.select()
				.from(companies)
				.where(and(eq(companies.userId, userId), eq(companies.gameId, game)));
			if (!company)
				throw new HTTPError({ statusMessage: "not permitted", status: 400 });

			[results] = await tx.select()
				.from(roundResults)
				.where(and(
					eq(roundResults.roundId, id),
					eq(roundResults.locked, false),
					eq(roundResults.companyId, company.id)
				));
			if (!results)
				throw new HTTPError({ statusMessage: "round results not found", status: 404 });
		});
		return (results);
	} catch (error: any) {
		if (error instanceof HTTPError)
			throw error;
		console.log(`Error at /api/round/results/[id]/update.patch: ${error.message}`);
		throw new HTTPError({ statusMessage: "round results update failed", status: 400 });
	}
});
