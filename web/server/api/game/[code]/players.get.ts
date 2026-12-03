import { defineEventHandler } from "h3";
import { Company, Player } from "#shared/types/game";
import type { User } from "#shared/types/user";

type PublicUser = Pick<User, "id" | "name">;

export default defineEventHandler(async (event: any): Promise<Player[]> => {
  const { user: session } = await requireUserSession(event);
  const gameCode = getRouterParam(event, "code");

  if (!gameCode)
    throw createError({ message: "Game code is required", status: 400 });

  const companies = await callGameService<Company[]>(
    `/api/game/${gameCode}/companies`,
    { method: "GET", userId: session.id },
  );
  // The user service only returns id and name, never credentials or the email
  const users = await callUserService<PublicUser[]>("/users/players", {
    method: "POST",
    userId: session.id,
    body: { userIds: companies.map((c) => c.userId) },
  });
  // Defense in depth: pick the public fields here too, whatever the user service returned
  const usersMap = new Map(
    users.map((u): [number, PublicUser] => [Number(u.id), { id: u.id, name: u.name }]),
  );

  return companies.map((company): Player => {
    const user = usersMap.get(company.userId);
    if (!user) {
      throw createError({
        statusCode: 502,
        statusMessage: `User service did not return user ${company.userId}`,
      });
    }
    return { ...company, user };
  });
});