import { defineEventHandler } from "h3";
import { Company, Player } from "#shared/types/game";
import { User } from "#shared/types/auth";

export default defineEventHandler(async (event: any): Promise<Player[]> => {
	const { user: session } = await requireUserSession(event);
	const gameCode = getRouterParam(event, "code");

	if (!gameCode)
		throw createError({ message: "Game code is required", status: 400 });
	const companies = await callGameService<Company[]>(
		`/api/game/${gameCode}/companies`,
		{ method: "GET", userId: session.id }
	);
	// The user service only returns id and name, never credentials or the email
	const users = await callUserService<Pick<User, "id" | "name">[]>(
		"/users/players", {
		method: "POST",
		userId: session.id,
		body: {
			userIds: companies.map(c => c.userId)
		}
	});
	// Defense in depth: pick the public fields here too, whatever the user service returned
	const usersMap = new Map(
		users.map((u): [number, Pick<User, "id" | "name">] => [Number(u.id), { id: u.id, name: u.name }])
	);
	return (companies.map((company: Company): Player => {
		const user = usersMap.get(company.userId);
		return ({
			...company,
			user: user,
		});
	}));
});
