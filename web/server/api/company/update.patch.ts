import { defineEventHandler, readBody } from "h3";
import type { Company } from "#shared/types/game";

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event);
  const body = await readBody(event);

  return callGameService<Company>("/api/company/update", {
    method: "PATCH",
    body,
    userId: user.id,
  });
});
