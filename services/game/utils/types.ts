import { games, companies, rounds, roundResults } from "@utils/db";

export type Game = typeof games.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Round = typeof rounds.$inferSelect;
export type RoundResult = typeof roundResults.$inferSelect;

export type CauseAndEffect = {
	companyId: number;
	// causes
	nDevelopers: number;
	nSalespeople: number;
	nSupport: number;
	marketing: number;
	price: number;
	// saved effects
	quality: number;
	customers: number;
	capital: number;
	// unsaved effects
	attr?: number;
	churn?: number;
	newCustomers?: number;
	costOfService?: number;
	revenue?: number;
	profit?: number;
	burn?: number;
	runway?: number;

	valuation?: number;
	// TODO:
	// employeeContentment?: number;
	// productivity?: number;
};


