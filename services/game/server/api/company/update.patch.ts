import { defineHandler, readValidatedBody } from "h3";
import { HTTPError } from "nitro";
import { and, eq } from "drizzle-orm";
import z from "zod";
import { db, games, companies } from "@utils/db";
import { publish } from "@utils/redis";
import { getUserId } from "@utils/user";

const validInput = z.union([
  z.strictObject({
    gameCode: z.string().min(6).max(12),
    ready: z.boolean(),
  }),
  z.strictObject({
    gameCode: z.string().min(6).max(12),
    name: z.string().trim().min(1).max(20),
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  }),
]);

export default defineHandler(async (event) => {
  const userId = getUserId(event);

  const body = await readValidatedBody(event, validInput.parse);

  let updatedCompany: typeof companies.$inferSelect | undefined;

  try {
    updatedCompany = await db.transaction(async (tx) => {
      const [game] = await tx
        .select({
          id: games.id,
          status: games.status,
          creatorId: games.creatorId,
        })
        .from(games)
        .where(eq(games.idCode, body.gameCode))
        .for("update");

      if (!game) {
        throw new HTTPError({
          statusMessage: "Game does not exist",
          status: 404,
        });
      }

      if (game.status !== "created") {
        throw new HTTPError({
          statusMessage: "Company settings can only be changed in the foyer",
          status: 400,
        });
      }

      if ("ready" in body) {
        if (game.creatorId === userId) {
          throw new HTTPError({
            status: 400,
            statusMessage: "The owner does not need to ready up",
          });
        }

        const [company] = await tx
          .update(companies)
          .set({ ready: body.ready })
          .where(
            and(eq(companies.gameId, game.id), eq(companies.userId, userId)),
          )
          .returning();

        if (!company) {
          throw new HTTPError({
            status: 403,
            statusMessage: "You are not a member of this foyer",
          });
        }

        return company;
      }

      const [company] = await tx
        .update(companies)
        .set({
          name: body.name,
          color: body.color,
        })
        .where(and(eq(companies.gameId, game.id), eq(companies.userId, userId)))
        .returning();

      if (!company) {
        throw new HTTPError({
          statusMessage: "Your company was not found in this foyer",
          status: 404,
        });
      }

      return company;
    });
  } catch (error: unknown) {
    if (error instanceof HTTPError) throw error;

    console.error(
      "Failed to update company:",
      error instanceof Error ? error.message : error,
    );

    throw new HTTPError({
      statusMessage: "Failed to update company",
      status: 500,
    });
  }

  await publish(`game:session:${body.gameCode}`, {
    type: "company_updated",
    company: updatedCompany,
  });

  return updatedCompany;
});
