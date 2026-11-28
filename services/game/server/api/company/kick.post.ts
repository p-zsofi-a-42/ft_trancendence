import { defineHandler, readValidatedBody } from "h3";
import { HTTPError } from "nitro";
import { and, eq } from "drizzle-orm";
import z from "zod";
import { db, games, companies } from "@utils/db";
import { publish } from "@utils/redis";

const validInput = z.strictObject({
  gameCode: z.string().min(6).max(12),
  companyId: z.number().int().positive(),
});

export default defineHandler(async (event) => {
  const requesterId = z.coerce
    .number()
    .int()
    .positive()
    .parse(event.req.headers.get("user-id"));
  const body = await readValidatedBody(event, validInput.parse);

  let kickedUserId: number;

  try {
    kickedUserId = await db.transaction(async (tx) => {
      const [game] = await tx
        .select({
          id: games.id,
          creatorId: games.creatorId,
          status: games.status,
        })
        .from(games)
        .where(eq(games.idCode, body.gameCode))
        .for("update");

      if (!game) {
        throw new HTTPError({ statusMessage: "Game not found", status: 404 });
      }
      if (game.creatorId !== requesterId) {
        throw new HTTPError({
          statusMessage: "Only the foyer owner can kick players",
          status: 403,
        });
      }
      if (game.status !== "created") {
        throw new HTTPError({
          statusMessage: "Players can only be kicked from the foyer",
          status: 400,
        });
      }

      const [company] = await tx
        .select({ id: companies.id, userId: companies.userId })
        .from(companies)
        .where(
          and(eq(companies.id, body.companyId), eq(companies.gameId, game.id)),
        );

      if (!company) {
        throw new HTTPError({
          statusMessage: "Company not found in this foyer",
          status: 404,
        });
      }
      if (company.userId === game.creatorId) {
        throw new HTTPError({
          statusMessage: "The owner cannot be kicked",
          status: 400,
        });
      }

      await tx
        .delete(companies)
        .where(
          and(eq(companies.id, company.id), eq(companies.gameId, game.id)),
        );

      return company.userId;
    });
  } catch (error: unknown) {
    if (error instanceof HTTPError) throw error;

    console.error(
      "Failed to kick company:",
      error instanceof Error ? error.message : error,
    );
    throw new HTTPError({
      statusMessage: "Failed to kick player",
      status: 500,
    });
  }

  await publish(`game:session:${body.gameCode}`, {
    type: "kicked",
    companyId: body.companyId,
    userId: kickedUserId,
  });

  return { success: true };
});
