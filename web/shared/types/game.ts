import { User } from "#shared/types/auth";

// TODO: redundant, use Game instead
export type Foyer = {
	name: string;
	companyCount: number;
};

export type Company = {
	id: number;
	userId: number;
	name: string;
	color: "red" | "blue" | "green" | "yellow" | "purple";
	createdAt: string;
};

export type Player = Company & {
	user: Pick<User, "id" | "name">,
};

export type Game = {
	idCode: string;
	nPlayers: number;
	nRounds: number;
	currentRound: number;
	seedCapital: number;
	creatorId: number;
	minutesPerRound: number;
	status: "created" | "ongoing" | "done";
	createdAt: string;
};

export type Round = {
	id: number;
	index: number;
	endsAt: string;
	status: "ongoing" | "paused" | "done";
};

export type RoundData = {
	round: Round;
	serverNow: string;
};

export type RoundResult = {
	id: number;
	roundId: number;
	companyId: number;
	capital: number;
	customers: number;
	quality: number;
	n_developers: number;
	n_salespeople: number;
	price: number;
	ownership: number;
	locked: boolean;
};

// roundIndex 0 is the start of the game, roundIndex k is the state after round k
export type RoundHistoryPoint = {
	roundIndex: number;
	capital: number;
	customers: number;
	quality: number;
	nDevelopers: number;
	nSalespeople: number;
	price: number;
	ownership: number;
};

export type CompanyHistory = {
	id: number;
	userId: number;
	name: string | null;
	color: string;
	history: RoundHistoryPoint[];
};

// Response of the game service, GET /api/game/:code/results
export type GameResultsData = {
	idCode: string;
	nRounds: number;
	seedCapital: number;
	companies: CompanyHistory[];
};

// Response of the web proxy, GET /api/game/:code/results
export type GameResults = Omit<GameResultsData, "companies"> & {
	companies: (CompanyHistory & { player: { id: number; name: string } })[];
};
