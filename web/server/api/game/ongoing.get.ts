import { defineEventHandler } from "h3";
import type { ActiveGame } from "#shared/types/game";

// The ongoing game the current user is part of, or null
export default defineEventHandler(async (event: any): Promise<ActiveGame | null> => {
	const { user } = await requireUserSession(event);

	return callGameService<ActiveGame | null>("/api/game/ongoing", { method: "GET", userId: user.id });
});
