import { DEFAULTS } from "@core/params";
import { mean, sum, max, min, floor } from "mathjs";
import type { RoundResult, CauseAndEffect } from "@utils/types";

const marketAppeal = (i: RoundResult, competitors: RoundResult[]): number => {
	const avgQ = competitors.map((c: RoundResult): number => c.quality);
	const avgP = competitors.map((c: RoundResult): number => c.price);
	// console.log(`avgQ: ${JSON.stringify(avgQ)}, avgP: ${JSON.stringify(avgP)}`);

	// (i.quality / mean(competitors.map((c: RoundResult): number => c.quality)))
	// 	* (mean(competitors.map((c: RoundResult): number => c.price)) / i.price)
	return ((i.quality / mean(avgQ)) * (mean(avgP) / i.price));
};
// TODO: integrate price shock
const churnRate = (attr: number): number => (max(DEFAULTS.BASE_CHURN)); //  + 1 / attr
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
export function calcEffects(companyResults: RoundResult, all: RoundResult[]): CauseAndEffect {
	let ce: CauseAndEffect = { ...companyResults } as CauseAndEffect;
	const competitors = all.filter(r => r.companyId != ce.companyId)
	// console.log(`all: ${JSON.stringify(all)}`);
	// console.log(`CAUSES: ${JSON.stringify(ce)}`);
	// console.log(`competitors: ${JSON.stringify(competitors)}`);


	ce.attr = marketAppeal(companyResults, competitors);
	ce.quality += ce.nDevelopers * DEFAULTS.Q_IMPROVEMENT;
	ce.churn = churnRate(ce.attr);
	const poolSize: number = DEFAULTS.POOL + churned(companyResults, competitors);

	// const allResults = [...competitors, companyResults];
	// const weights = allResults.map(i => ({
	// 	id: i.companyId,
	// 	salp: i.nSalespeople,
	// 	attr: marketAppeal(i, allResults.filter(o => i.companyId != o.companyId)),
	// }));
	// const totalWeight = sum(weights.map(w => w.salp ? w.salp : 1 * w.attr));
	// const capacity = ce.nSalespeople * DEFAULTS.SALES_CAPA;
	// const share = (ce.attr * ce.nSalespeople ? ce.nSalespeople : 1) / totalWeight;
	//
	// console.log(`newCustomers breakdown (company ${ce.companyId}):
	// 	poolSize        = ${DEFAULTS.POOL} + churned(${churned(companyResults, competitors)}) = ${poolSize}
	// 	own attr        = ${ce.attr}
	// 	own salespeople = ${ce.nSalespeople}
	// 	own weight      = attr * salp = ${ce.attr * ce.nSalespeople}
	// 	all weights     = ${JSON.stringify(weights)}
	// 	totalWeight     = ${totalWeight}
	// 	share           = own weight / totalWeight = ${share}
	// 	poolSize*share  = ${poolSize * share}
	// 	capacity        = salp * SALES_CAPA(${DEFAULTS.SALES_CAPA}) = ${capacity}
	// 	newCustomers    = min(capacity, poolSize*share) = ${min(capacity, poolSize * share)}`);
	// TODO: include the marketing budget
	ce.newCustomers = min(
		ce.nSalespeople * DEFAULTS.SALES_CAPA,
		poolSize * ((ce.attr * ce.nSalespeople ? ce.nSalespeople : 1) / sum(all.map(i =>
			i.nSalespeople ? i.nSalespeople : 1 * marketAppeal(i, all.filter(o => i.companyId != o.companyId))
		)))
	);
	ce.customers += ce.newCustomers;
	ce.customers -= ce.customers * ce.churn;
	ce.costOfService = DEFAULTS.CONST_EXPENSES + DEFAULTS.COST_CUSTOMER * ce.customers;
	ce.revenue = ce.customers * ce.price * DEFAULTS.MONTHS;
	ce.profit = ce.revenue - ce.costOfService;
	ce.capital += ce.profit;
	ce.valuation = ce.customers * ce.price * 12 * DEFAULTS.MULTIPLE;

	ce.customers = Math.trunc(ce.customers);
	ce.capital = Math.trunc(ce.capital);
	ce.quality = Math.trunc(ce.quality);
	console.log(`EFFECTS: ${JSON.stringify(ce)}`);

	return ce;
}
