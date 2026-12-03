import { defineEventHandler, createError } from "h3";

export default defineEventHandler(async (event: any): Promise<any> => {
	const { user } = await requireUserSession(event);
	const gameCode = getRouterParam(event, "code");

	if (!gameCode)
		throw createError({ message: "Game code is required", status: 400 });

	return (callGameService<any>(`/api/game/${gameCode}/round`, { method: "GET", userId: user.id }));
});
