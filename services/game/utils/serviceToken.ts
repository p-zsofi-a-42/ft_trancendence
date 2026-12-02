import { createHmac, timingSafeEqual } from "node:crypto";

const b64url = (input: string) => Buffer.from(input, "base64url");

// Verifies an HS256 JWT signed by the web service (iss "web", aud "game") and returns its subject.
// Returns null for anything else: bad signature, other algorithm, expired, wrong issuer or audience.
export function verifyServiceToken(token: string, secret: string): string | null {
	const parts = token.split(".");
	if (parts.length !== 3)
		return null;
	const [header, payload, signature] = parts as [string, string, string];
	try {
		if (JSON.parse(b64url(header).toString()).alg !== "HS256")
			return null;
		const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
		const actual = b64url(signature);
		if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
			return null;
		const claims = JSON.parse(b64url(payload).toString());
		const audiences: unknown[] = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
		if (claims.iss !== "web" || !audiences.includes("game"))
			return null;
		if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now())
			return null;
		return typeof claims.sub === "string" && claims.sub !== "" ? claims.sub : null;
	} catch {
		return null;
	}
}
