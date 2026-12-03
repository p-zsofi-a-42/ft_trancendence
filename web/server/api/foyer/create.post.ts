import { defineEventHandler, readBody, createError } from "h3";
import { Game } from "#shared/types/game";

export default defineEventHandler(async (event: any): Promise<Game> => {
	const { user } = await requireUserSession(event);
	const body = await readBody(event);

	return callGameService<Game>("/api/game/create", { method: "POST", body: body, userId: user.id });
});
