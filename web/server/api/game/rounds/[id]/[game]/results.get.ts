import { defineEventHandler, createError } from "h3";
import { RoundResult } from "~~/shared/types/game";

export default defineEventHandler(async (event: any): Promise<any> => {
	const id = getRouterParam(event, "id");
	const game = getRouterParam(event, "game");
	const { user } = await requireUserSession(event);

	if (!id)
		throw createError({ message: "Round id is required", status: 400 });

	return (callGameService<RoundResult>(`/api/round/${id}/${game}/results`, { method: "GET", userId: user.id }));
});
