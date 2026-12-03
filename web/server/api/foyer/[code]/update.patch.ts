import { defineEventHandler, readBody, createError } from "h3";
import type { Game } from "#shared/types/game";

export default defineEventHandler(
  async (event: any): Promise<Game | { success: true }> => {
    const gameCode = getRouterParam(event, "code");
    const body = await readBody(event);
    const { user } = await requireUserSession(event);

    if (!gameCode)
      throw createError({ message: "Game code is required", status: 400 });

    return callGameService<Game | { success: true }>(
      `/api/game/${gameCode}/update`,
      { method: "PATCH", body, userId: user.id },
    );
  },
);
