import { defineEventHandler, getValidatedRouterParams, readValidatedBody } from "h3";
import { HTTPError } from "nitro";
import { and, eq } from "drizzle-orm";
import z from "zod";
import { idParams } from "@utils/game";
import { getUserId } from "@utils/user";
import { db, companies, roundResults } from "@utils/db";
import type { Company, RoundResult } from "@utils/types";
import { DEFAULTS } from "@core/params";


export const routerParams = z.object({
	id: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
	game: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
});


const validInput = z.strictObject({
	nDevelopers: z.number().int().min(0),
	nSalespeople: z.number().int().min(0),
	nSupport: z.number().int().min(0),
	marketing: z.number().int().min(0),
	price: z.number().int().min(1),
}).partial();

export default defineEventHandler(async (event): Promise<RoundResult> => {
	const { id, game } = await getValidatedRouterParams(event, routerParams);
	const userId = getUserId(event);
	let company: Company
	let results: RoundResult;
	const body = await readValidatedBody(event, validInput.parse);

	try {
		await db.transaction(async (tx) => {
			[company] = await tx.select()
				.from(companies)
				.where(and(eq(companies.userId, userId), eq(companies.gameId, game)));
			if (!company)
				throw new HTTPError({ statusMessage: "update not permitted", status: 400 });
			[results] = await tx.select()
				.from(roundResults)
				.where(and(
					eq(roundResults.id, id),
					eq(roundResults.locked, false),
					eq(roundResults.companyId, company.id)
				));
			if (!results)
				throw new HTTPError({ statusMessage: "round results not found", status: 404 });
			// Costs are charged when the round closes; here we only make sure the decisions are affordable
			const d = { ...results, ...body };
			const spending = DEFAULTS.CONST_EXPENSES + d.marketing +
				(d.nDevelopers + d.nSalespeople + d.nSupport) * DEFAULTS.COST_EMPLOYEE;
			if (spending > results.capital)
				throw new HTTPError({ statusMessage: "update is unaffordable", status: 400 });
			if (Object.keys(body).length === 0)
				return;
			[results] = await tx.update(roundResults)
				.set(body)
				.where(eq(roundResults.id, id))
				.returning();
		});
		return (results);
	} catch (error: any) {
		if (error instanceof HTTPError)
			throw error;
		console.log(`Error at /api/round/results/[id]/update.patch: ${error.message}`);
		throw new HTTPError({ statusMessage: "round results update failed", status: 400 });
	}
});
