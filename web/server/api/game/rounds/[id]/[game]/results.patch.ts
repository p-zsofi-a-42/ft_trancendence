import { defineEventHandler, createError } from "h3";
import type { RoundResult } from "#shared/types/game";

export default defineEventHandler(async (event: any): Promise<RoundResult> => {
	const resultsId = getRouterParam(event, "id");
	const gameId = getRouterParam(event, "game");
	const { user } = await requireUserSession(event);
	const body = await readBody(event);

	if (!resultsId)
		throw createError({ message: "Results id is required", status: 400 });
	return (callGameService<RoundResult>(`/api/round/${resultsId}/${gameId}/results`, {
		method: "PATCH", userId: user.id, body: body
	}));
});

