import { DEFAULTS } from "@core/params";
import { mean, sum, max, min, floor } from "mathjs";
import { type RoundResult } from "@utils/types";

type Cause = {
	// player input
	nDevelopers: number;
	nSalespeople: number;
	nSupport: number;
	marketing: number;
	price: number;
	// previous results
	quality: number;
	customers: number;
};

type Effect = {
	quality: number;
	attr?: number;
	churn?: number;
	poolShare?: number;
	customers: number;
	costOfService?: number;
	valuation?: number;
	productivity?: number;
	// TODO:
	// employeeContentment: number;
};

type CauseAndEffect = {
	// causes
	nDevelopers: number;
	nSalespeople: number;
	nSupport: number;
	marketing: number;
	price: number;
	// saved effects
	quality: number;
	customers: number;
	// unsaved effects
	attr?: number;
	churn?: number;
	newCustomers?: number;
	costOfService?: number;
	valuation?: number;
	productivity?: number;
	// TODO:
	// employeeContentment: number;
};

const marketAppeal = (i: RoundResult, competitors: RoundResult[]): number => (
	(i.quality / mean(competitors.map((c: RoundResult): number => c.quality)))
	* (mean(competitors.map((c: RoundResult): number => c.price)) / i.price)
);
// TODO: integrate price shock
const churnRate = (attr: number): number => (max(DEFAULTS.BASE_CHURN + 1 / attr));
// Recycled customers (number of customers lost by the competition)
const churned = (i: RoundResult, competitors: RoundResult[]): number => (
	sum(competitors.map((c: RoundResult): number => (
		floor(c.customers * churnRate(marketAppeal(
			c, [...competitors, i].filter(o => c.companyId != o.companyId)
		)))
	)))
);

// game: Game, round: Round, 
// CONCERN: too many repeating calculations
export function calcResult(companyResults: RoundResult, competitors: RoundResult[]): RoundResult {
	const ce: CauseAndEffect = companyResults;

	ce.attr = marketAppeal(companyResults, competitors);
	ce.quality += ce.nDevelopers * DEFAULTS.Q_IMPROVEMENT;
	ce.churn = churnRate(ce.attr);
	const poolSize: number = DEFAULTS.POOL + churned(companyResults, competitors);
	// TODO: include the marketing budget
	ce.newCustomers = min(
		ce.nSalespeople * DEFAULTS.SALES_CAPA,
		poolSize * ((ce.attr * ce.nSalespeople) / sum([...competitors, companyResults].map(i =>
			i.nSalespeople * marketAppeal(i, [...competitors, companyResults].filter(o => i.companyId != o.companyId))
		)))
	);


	return companyResults;
}

// CHANGE LOG:
// 1. updated the talbe schemas for round and roundResults
// 2. created separate file for all types (utils/types.ts)
