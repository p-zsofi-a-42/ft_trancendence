import { createError } from "h3";
import { SignJWT } from "jose";

// Short-lived token the game service verifies before trusting the user id (see services/game/server/middleware/auth.ts).
async function signGameToken(userId: number | string): Promise<string> {
	return new SignJWT({})
		.setProtectedHeader({ alg: "HS256" })
		.setSubject(String(userId))
		.setIssuer("web")
		.setAudience("game")
		.setIssuedAt()
		.setExpirationTime("60s")
		.sign(new TextEncoder().encode(useRuntimeConfig().gameTokenSecret));
}

export async function callGameService<T>(
	path: string,
	options: { method?: "GET" | "POST" | "PATCH"; body?: unknown; userId: number | string },
): Promise<T> {
	const headers: Record<string, string> = {
		authorization: `Bearer ${await signGameToken(options.userId)}`,
	}
	try {
		return await $fetch<T>(`${useRuntimeConfig().gameServiceUrl}${path}`, {
			method: options.method ?? "POST",
			body: options.body,
			headers,
		});
	} catch (error: any) {
		console.log(`Error calling game service at ${path}: ${error.message}`);
		const statusCode = error?.statusCode ?? error?.response?.status;

		if (statusCode && statusCode >= 400 && statusCode < 500)
			throw createError(error);
		throw createError({ message: "Game service unavailable", status: 502 });
	}
}
