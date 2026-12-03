import { DEFAULTS } from "@core/params";
import { mean, sum, max, min, floor } from "mathjs";
import type { RoundResult, CauseAndEffect } from "@utils/types";

// a / b, but returns the fallback instead of Infinity/NaN when b is 0
const div = (a: number, b: number, fallback = 1): number => (b === 0 ? fallback : a / b);

// TODO: add weights marketing
// How attractive a company is compared to the average of its competitors.
// 1 = exactly average, above 1 = better. Quality counts squared, so it matters most.
const marketAppeal = (i: RoundResult, competitors: RoundResult[]): number => {
	const avgQ = mean(competitors.map((c: RoundResult): number => c.quality));
	const avgP = mean(competitors.map((c: RoundResult): number => c.price));
	const avgM = mean(competitors.map((c: RoundResult): number => c.marketing));

	const quality = div(i.quality, avgQ) ** 2;
	const price = div(avgP, i.price); // cheaper than the competition -> above 1
	const marketing = div(i.marketing, avgM); // neutral (1) if nobody spends on marketing

	return quality * price * marketing;
};

// How far the own price is above what the market tolerates (2.5x the average price).
// A level above 1 means a price shock. 0 if there is no price to compare with.
const priceLevel = (i: RoundResult, competitors: RoundResult[]): number => {
	const compsAvg = mean(competitors.map(c => c.price));
	return div(i.price, DEFAULTS.PRICE_LEVEL_MULTIPLE * compsAvg, 0);
};

// Share of customers lost because of a price shock, at most 90%.
// Grows with the level until it hits the cap, and is never negative.
const shockLoss = (level: number): number => (
	max(0, min(.9, .9 * (level - 1) / DEFAULTS.PRICE_SHOCK_RAMP))
);

// Support lowers churn: factor 1 if every customer is covered, up to 2 with no support.
const supportFactor = (i: RoundResult): number => {
	if (i.customers === 0) return 1; // nobody to look after
	const coverage = (i.nSupport * DEFAULTS.SUPP_CAPA) / i.customers; // 1 = just enough support
	return 2 - min(1, coverage);
};

// Share of the customers that leave in a round (0 to 1).
// Either the normal churn (base rate, adjusted by support) or the shock loss, whichever is higher.
const churnRate = (i: RoundResult, competitors: RoundResult[]): number => {
	const level = priceLevel(i, competitors);
	const base = DEFAULTS.BASE_CHURN * supportFactor(i);
	return min(1, max(base, shockLoss(level)));
};

// Customers the competition loses this round. They go back into the pool
// and can be won by anyone, including i.
const churned = (i: RoundResult, competitors: RoundResult[]): number => (
	sum(competitors.map((c: RoundResult): number => (
		floor(c.customers * churnRate(
			c, [...competitors, i].filter(o => c.companyId != o.companyId)
		))
	)))
);

// Calculates the next state of one company. Only reads the untouched
// start-of-round data, just the copy `ce` gets changed.
export function calcEffects(companyResults: RoundResult, all: RoundResult[]): CauseAndEffect {
	// a single player has nobody to compete with, nothing to calculate
	if (all.length <= 1)
		return (companyResults);
	const ce: CauseAndEffect = { ...companyResults } as CauseAndEffect;
	const competitors = all.filter(r => r.companyId != ce.companyId);

	ce.attr = marketAppeal(companyResults, competitors);
	ce.quality += ce.nDevelopers * DEFAULTS.Q_IMPROVEMENT; // developers improve the product
	ce.churn = churnRate(companyResults, competitors);

	// new customers available this round: the base pool plus everyone the competition lost
	const poolSize: number = DEFAULTS.POOL + churned(companyResults, competitors);

	// The pool is split by weight (salespeople x appeal).
	// Own share = own weight / sum of all weights, 0 if nobody has any weight.
	const weight = (i: RoundResult): number => (
		i.nSalespeople * marketAppeal(i, all.filter(o => i.companyId != o.companyId))
	);
	const share = div(ce.attr * ce.nSalespeople, sum(all.map(weight)), 0);

	// new customers: own share of the pool, capped by what the salespeople can handle
	ce.newCustomers = floor(min(ce.nSalespeople * DEFAULTS.SALES_CAPA, poolSize * share));

	// Customers after this round: start amount minus churn plus new customers.
	// Churn only hits the starting customers, so new ones can't leave right away.
	ce.customers = companyResults.customers
		- floor(companyResults.customers * ce.churn) + ce.newCustomers;

	// capital: costs are a fixed amount plus a cost per customer, employee, and marketing
	ce.costOfService = DEFAULTS.CONST_EXPENSES + DEFAULTS.COST_CUSTOMER * ce.customers
		+ (ce.nDevelopers + ce.nSalespeople + ce.nSupport) * DEFAULTS.COST_EMPLOYEE + ce.marketing;
	ce.revenue = ce.customers * ce.price * DEFAULTS.MONTHS; // price is per month, a round is a quarter
	ce.profit = ce.revenue - ce.costOfService;
	ce.capital += ce.profit;
	ce.valuation = ce.customers * ce.price * 12 * DEFAULTS.MULTIPLE; // yearly revenue x multiple

	// the db columns are integers
	ce.capital = Math.trunc(ce.capital);
	ce.quality = Math.trunc(ce.quality);
	console.log(`EFFECTS: ${JSON.stringify(ce)}`);
	return ce;
}
