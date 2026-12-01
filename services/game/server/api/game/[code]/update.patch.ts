import { defineHandler, readValidatedBody, getValidatedRouterParams } from "h3";
import { HTTPError } from "nitro";
import z, { iso } from "zod";
import { and, eq, not } from "drizzle-orm";
import { games, companies, rounds, roundResults, db } from "@utils/db";
import { publish } from "@utils/redis";

const validParams = z.object({
  code: z.string().min(6).max(12),
});

// Validates Input from foyer settings
const settingsInput = z
  .strictObject({
    nPlayers: z.number().int().min(1).max(5),
    nRounds: z.number().int().min(1).max(40),
    seedCapital: z.coerce.number().min(100_000).max(10_000_000),
    minutesPerRound: z.number().int().min(1).max(60),
  })
  .partial();

// Validates Leaving from foyer
const leaveInput = z.strictObject({
  action: z.literal("leave"),
});

const validInput = z.union([settingsInput, leaveInput]);

/*
 * Update a game, identified by its game code, with the fields provided in the request body validated against the validInput schema.
 * The user making the request must be the creator of the game.
 */
export default defineHandler(async (event) => {
  const routerParams = await getValidatedRouterParams(event, validParams);
  const userId = z.coerce
    .number()
    .int()
    .positive()
    .parse(event.req.headers.get("user-id"));
  const body = await readValidatedBody(event, validInput.parse);

  if ("action" in body) {
    let result: { isOwner: boolean; userIds: number[] };

    try {
      result = await db.transaction(async (tx) => {
        const [game] = await tx
          .select({
            id: games.id,
            creatorId: games.creatorId,
            status: games.status,
          })
          .from(games)
          .where(eq(games.idCode, routerParams.code))
          .for("update");

        if (!game) {
          throw new HTTPError({
            status: 404,
            statusMessage: "Foyer not found",
          });
        }

        if (game.status !== "created") {
          throw new HTTPError({
            status: 400,
            statusMessage: "Players can only leave before the game starts",
          });
        }

        // If Owner leaves the game gets cleaned up and removed
        const isOwner = game.creatorId === userId;
        if (isOwner) {
          const participants = await tx
            .select({ userId: companies.userId })
            .from(companies)
            .where(eq(companies.gameId, game.id));

          const userIds = [
            ...new Set([game.creatorId, ...participants.map((p) => p.userId)]),
          ];

          await tx.delete(roundResults).where(eq(roundResults.gameId, game.id));
          await tx.delete(rounds).where(eq(rounds.gameId, game.id));
          await tx.delete(companies).where(eq(companies.gameId, game.id));
          await tx.delete(games).where(eq(games.id, game.id));

          return { isOwner, userIds };
        }

        const [company] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(
            and(eq(companies.gameId, game.id), eq(companies.userId, userId)),
          );

        if (!company) {
          throw new HTTPError({
            status: 403,
            statusMessage: "You are not a member of this foyer",
          });
        }

        await tx.delete(companies).where(eq(companies.id, company.id));

        return { isOwner, userIds: [userId] };
      });
    } catch (error: unknown) {
      if (error instanceof HTTPError) throw error;

      console.error(
        "Failed to leave foyer:",
        error instanceof Error ? error.message : error,
      );
      throw new HTTPError({
        status: 500,
        statusMessage: "Failed to leave foyer",
      });
    }

    for (const kickedUserId of result.userIds) {
      await publish(`game:session:${routerParams.code}`, {
        type: "kicked",
        userId: kickedUserId,
        reason: result.isOwner ? "owner_left" : "left",
      });
    }

    return { success: true as const };
  }

  let row = undefined;
  const settings = settingsInput.parse(body);

  if (Object.keys(settings).length === 0)
    throw new HTTPError({ statusMessage: "empty body", status: 400 });
  try {
    [row] = await db.transaction(async (tx) => {
      const [game] = await tx
        .select({
          id: games.id,
          nPlayers: games.nPlayers,
        })
        .from(games)
        .where(
          and(
            eq(games.idCode, routerParams.code),
            eq(games.creatorId, userId),
            not(eq(games.status, "done")),
          ),
        )
        .for("update");

      if (!game) return [];

      const currentPlayers = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.gameId, game.id));

      const requestedCapacity = settings.nPlayers ?? game.nPlayers;

      if (currentPlayers.length > requestedCapacity) {
        throw new HTTPError({
          statusMessage: `cannot set Number of Players below the current player count (${currentPlayers.length})`,
          status: 400,
        });
      }
      return tx
        .update(games)
        .set(settings)
        .where(eq(games.id, game.id))
        .returning();
    });
  } catch (error: any) {
    console.log(`Error at /api/game/[code]/update.patch: ${error.message}`);
    if (error instanceof HTTPError) throw error;
    throw new HTTPError({ statusMessage: "game update failed", status: 500 });
  }
  if (!row) {
    throw new HTTPError({ statusMessage: "update not permitted", status: 400 });
  }

  await publish(`game:session:${routerParams.code}`, {
    type: "settings_updated",
    game: row,
  });

  console.log(
    `game(${routerParams.code}) successfully updated: ${JSON.stringify(row)}`,
  );

  return row;
});
