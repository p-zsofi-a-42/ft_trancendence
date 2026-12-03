import { SignJWT } from 'jose'

// Short-lived token that tells the user service which user the request is for.
// Without a user id (login, registration) the token only proves the call comes from the web service.
export async function signServiceToken(userId?: number | string) {
	return new SignJWT({})
		.setProtectedHeader({ alg: 'HS256' })
		.setSubject(userId === undefined ? 'service' : String(userId))
		.setIssuer('web')
		.setAudience('user')
		.setIssuedAt()
		.setExpirationTime('60s')
		.sign(new TextEncoder().encode(useRuntimeConfig().userTokenSecret))
}

// Calls the user service with the appropriate authorization header.
// 1. path: the endpoint path to call on the user service.
// 2. options: an object containing optional method, body, userId and clientIp.
//    clientIp is the end user's address; the user service uses it to rate limit logins.
// 3. Returns a Promise resolving to the response of type T.
export async function callUserService<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: Record<string, unknown>; userId?: number | string; clientIp?: string } = {},
): Promise<T> {
	const headers: Record<string, string> = {
		authorization: `Bearer ${await signServiceToken(options.userId)}`,
	}
	if (options.clientIp)
		headers['x-client-ip'] = options.clientIp
	try {
		// Call the user service with the given path and options
		const res: unknown = await $fetch(`${useRuntimeConfig().userServiceUrl}${path}`, {
			method: options.method ?? 'POST',
			body: options.body,
			headers,
		})
		return res as T
	} catch (err: any) {
		throw createError({
			statusCode: err.statusCode ?? 502,
			statusMessage: err.data?.message ?? 'User service unavailable',
		})
	}
}

// Fetches a non-JSON response from the user service (e.g. an image). Returns null on 404.
export async function fetchUserServiceFile(
	path: string,
	userId: number | string,
): Promise<{ data: ArrayBuffer; type: string } | null> {
	const res = await $fetch.raw<ArrayBuffer>(`${useRuntimeConfig().userServiceUrl}${path}`, {
		responseType: 'arrayBuffer',
		headers: { authorization: `Bearer ${await signServiceToken(userId)}` },
		ignoreResponseError: true,
	})
	if (res.status === 404) return null
	if (!res.ok || !res._data) {
		throw createError({ statusCode: 502, statusMessage: 'User service unavailable' })
	}
	return { data: res._data, type: res.headers.get('content-type') ?? 'application/octet-stream' }
}
