import type { H3Event } from "h3";
import { HTTPError } from "nitro";

// The id of the calling user. It is set by server/middleware/auth.ts from the verified service token.
export function getUserId(event: H3Event): number {
	const userId = event.context.userId;
	if (!Number.isSafeInteger(userId) || userId < 1)
		throw new HTTPError({ status: 401, statusMessage: "unauthorized" });
	return userId;
}
