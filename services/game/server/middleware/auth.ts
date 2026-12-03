import { defineHandler, getRequestHeader } from "h3";
import { HTTPError } from "nitro";
import { verifyServiceToken } from "@utils/serviceToken";

const secret = process.env.TOKEN_SECRET;
if (!secret || secret.length < 32)
	throw new Error("TOKEN_SECRET must be set and at least 32 characters long");

// Every request must carry a service token signed by the web service. The user id comes
// from the verified token (event.context.userId), never from a client-supplied header.
export default defineHandler((event) => {
	const header = getRequestHeader(event, "authorization") ?? "";
	const token = header.startsWith("Bearer ") ? header.slice(7) : "";
	const sub = verifyServiceToken(token, secret);
	const userId = Number(sub);
	if (!Number.isSafeInteger(userId) || userId < 1)
		throw new HTTPError({ status: 401, statusMessage: "unauthorized" });
	event.context.userId = userId;
});
