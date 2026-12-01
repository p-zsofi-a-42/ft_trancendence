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

	console.log("hello hello");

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
			results.capital -= DEFAULTS.CONST_EXPENSES +
				(body.marketing ?? 0) +
				(body.nDevelopers ?? 0) * DEFAULTS.COST_EMPLOYEE +
				(body.nSalespeople ?? 0) * DEFAULTS.COST_EMPLOYEE +
				(body.nSupport ?? 0) * DEFAULTS.COST_EMPLOYEE;
			if (results.capital < 0)
				throw new HTTPError({ statusMessage: "update is unaffordable", status: 400 });
			console.log(`set to: ${JSON.stringify({ ...body, capital: results.capital })}`);
			[results] = await tx.update(roundResults)
				.set({ ...body, capital: results.capital })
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
