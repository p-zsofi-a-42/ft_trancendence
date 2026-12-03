import type { User } from "#shared/types/user";

// TODO: redundant, use Game instead
export type Foyer = {
  name: string;
  companyCount: number;
};

export type Company = {
  id: number;
  userId: number;
  name: string;
  color: string;
  createdAt: string;
  ready: boolean;
};

// This is just for the foyer
export type CompanyConfig = {
  name: string;
  color: CompanyColor;
};

export const COMPANY_COLOR_HEX = {
  red: "#ef4444",
  blue: "#3b82f6",
  green: "#22c55e",
  yellow: "#eab308",
  purple: "#a855f7",
} as const;

export type CompanyColor = keyof typeof COMPANY_COLOR_HEX;

export type Player = Company & {
  user: Pick<User, "id" | "name">;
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

export type ActiveGame = {
  idCode: string;
  status: "ongoing";
};

export type Round = {
  gameId: number;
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
  gameId: number;
  roundId: number;
  companyId: number;
  capital: number;
  customers: number;
  quality: number;
  nDevelopers: number;
  nSalespeople: number;
  nSupport: number;
  price: number;
  marketing: number;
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

// KPIs of one completed round. roundIndex is the 0-based index of that round
export type RoundStats = {
  roundIndex: number;
  customers: number;
  netCustomers: number;
  marketing: number;
  nSalespeople: number;
  quality: number;
  nDevelopers: number;
  nSupport: number;
  capital: number;
  profit: number;
  revenue: number;
  price: number;
  valuation: number;
};

// Response of GET /api/game/:code/stats (own company, completed rounds only)
export type GameStats = {
  idCode: string;
  color: string;
  rounds: RoundStats[];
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

// roundIndex k is the state at the start of round k (0 is the start of the game)
export type StandingsPoint = {
	roundIndex: number;
	capital: number;
	customers: number;
	quality: number;
	price: number;
	valuation: number;
};

export type CompanyStandings = {
	id: number;
	userId: number;
	name: string | null;
	color: string;
	history: StandingsPoint[];
};

// Response of the game service, GET /api/game/:code/standings
export type GameStandingsData = {
	idCode: string;
	nRounds: number;
	seedCapital: number;
	companies: CompanyStandings[];
};

// Response of the web proxy, GET /api/game/:code/standings
export type GameStandings = Omit<GameStandingsData, "companies"> & {
	companies: (CompanyStandings & { player: { id: number; name: string } })[];
};
