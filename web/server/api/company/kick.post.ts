import { defineEventHandler, readBody } from "h3";

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event);
  const body = await readBody(event);

  return callGameService("/api/company/kick", {
    method: "POST",
    body,
    userId: user.id,
  });
});
