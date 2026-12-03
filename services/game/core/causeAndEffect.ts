import { DEFAULTS } from "@core/params";
import { mean, sum, max, min, floor } from "mathjs";
import type { RoundResult, CauseAndEffect } from "@utils/types";

// TODO: protect

// TODO: add weights marketing
const marketAppeal = (i: RoundResult, competitors: RoundResult[]): number => {
	const avgQ = competitors.map((c: RoundResult): number => c.quality);
	const avgP = competitors.map((c: RoundResult): number => c.price);
	const avgM = mean(competitors.map((c: RoundResult): number => c.marketing));
	// console.log(`avgQ: ${JSON.stringify(avgQ)}, avgP: ${JSON.stringify(avgP)}, avgM: ${avgM}`);
	// console.log(`((i.quality / mean(avgQ)) ** 2): ${((i.quality / mean(avgQ)) ** 2)} * (mean(avgP) / i.price) * ((i.marketing ?? 1) / (mean(avgM) ?? 1): ${(i.marketing ? i.marketing : 1 / avgM ? avgM : 1)}) = ${((i.quality / mean(avgQ)) ** 2) * (mean(avgP) / i.price) * (i.marketing ? i.marketing : 1 / avgM ? avgM : 1)}`);


	return (((i.quality / mean(avgQ)) ** 2) * (mean(avgP) / i.price) * (i.marketing ? i.marketing : 1 / avgM ? avgM : 1));
};
// TODO: integrate attr, price shock and support
const churnRate = (attr: number): number => (DEFAULTS.BASE_CHURN)// + attr == 1 ? 0 : 1 / attr); // max of
// Recycled customers (number of customers lost by the competition)
const churned = (i: RoundResult, competitors: RoundResult[]): number => (
	sum(competitors.map((c: RoundResult): number => (
		floor(c.customers * churnRate(marketAppeal(
			c, [...competitors, i].filter(o => c.companyId != o.companyId)
		)))
	)))
);

export function calcEffects(companyResults: RoundResult, all: RoundResult[]): CauseAndEffect {
	let ce: CauseAndEffect = { ...companyResults } as CauseAndEffect;
	const competitors = all.filter(r => r.companyId != ce.companyId)
	// console.log(`all: ${ JSON.stringify(all) }`);
	// console.log(`CAUSES: ${ JSON.stringify(ce) }`);
	// console.log(`competitors: ${ JSON.stringify(competitors) }`);


	ce.attr = marketAppeal(companyResults, competitors);
	ce.quality += ce.nDevelopers * DEFAULTS.Q_IMPROVEMENT;
	ce.churn = churnRate(ce.attr);
	const poolSize: number = DEFAULTS.POOL + churned(companyResults, competitors);

	ce.newCustomers = min(
		ce.nSalespeople * DEFAULTS.SALES_CAPA,
		poolSize * ((ce.attr * ce.nSalespeople ? ce.nSalespeople : 1) / sum(all.map(i =>
			i.nSalespeople ? i.nSalespeople : 1 * marketAppeal(i, all.filter(o => i.companyId != o.companyId))
		)))
	);
	ce.customers += ce.newCustomers;
	ce.customers -= ce.customers * ce.churn;
	ce.costOfService = DEFAULTS.CONST_EXPENSES + DEFAULTS.COST_CUSTOMER * ce.customers
		+ (ce.nDevelopers + ce.nSalespeople + ce.nSupport) * DEFAULTS.COST_EMPLOYEE
		+ ce.marketing;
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
