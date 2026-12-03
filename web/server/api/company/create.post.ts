import { defineEventHandler, readBody, createError } from "h3"
import { Company } from "#shared/types/game";

export default defineEventHandler(async (event: any): Promise<Company> => {
	const { user } = await requireUserSession(event);
	const body = await readBody(event);

	return callGameService<Company>('/api/company/create', { method: 'POST', body: body, userId: user.id });
});
