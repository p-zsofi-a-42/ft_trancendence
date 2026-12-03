import { GAME } from "@core/params";
import type { Game, Round, roundResults } from "@utils/db";

// a / b, or the fallback when b is 0 (the only way we can get NaN/Infinity here)
const div = (a: number, b: number, fallback = 1): number =>
  b === 0 ? fallback : a / b;

// TODO: add weights marketing
// How attractive a company is compared to the average of the others (1 = average)
const marketAppeal = (i: RoundResult, competitors: RoundResult[]): number => {
  const avgQ = mean(competitors.map((c: RoundResult): number => c.quality));
  const avgP = mean(competitors.map((c: RoundResult): number => c.price));
  const avgM = mean(competitors.map((c: RoundResult): number => c.marketing));

  const quality = div(i.quality, avgQ) ** 2;
  const price = div(avgP, i.price); // cheaper than the others -> above 1
  const marketing = div(i.marketing, avgM); // neutral if nobody spends anything

  return quality * price * marketing;
};

// Price shock level		max( P / (2.5 x Pavg), P / (2 x own last price) ); shock if level > 1
// (only the first part, there's no last price yet)
const priceLevel = (i: RoundResult, competitors: RoundResult[]): number => {
  const compsAvg = mean(competitors.map((c) => c.price));
  return div(i.price, DEFAULTS.PRICE_LEVEL_MULTIPLE * compsAvg, 0);
};

// Shock loss		min(90%, 90% x (level - 1) / ramp); during a shock: 0 new customers
// max(0, ..) so a low price level can't give a negative loss
const shockLoss = (level: number): number =>
  max(0, min(0.9, (0.9 * (level - 1)) / DEFAULTS.PRICE_SHOCK_RAMP));

// Churn		max( Base x InvA (max. 100%), shock loss ); customers lost = customers x churn
// support factor: 1.5 without any support, 0.4 when every customer is covered
const supportFactor = (i: RoundResult): number => {
  if (i.customers === 0) return 1; // nobody to look after
  const coverage = (i.nSupport * DEFAULTS.SUPP_CAPA) / i.customers; // 1 = just enough
  return 1.5 - min(1, coverage) * (1.5 - 0.4);
};

const churnRate = (i: RoundResult, competitors: RoundResult[]): number => {
  const level = priceLevel(i, competitors);
  const base = DEFAULTS.BASE_CHURN * supportFactor(i);
  return min(1, max(base, shockLoss(level)));
};

// Recycled customers (number of customers lost by the competition)
const churned = (i: RoundResult, competitors: RoundResult[]): number =>
  sum(
    competitors.map((c: RoundResult): number =>
      floor(
        c.customers *
          churnRate(
            c,
            [...competitors, i].filter((o) => c.companyId != o.companyId),
          ),
      ),
    ),
  );

// Reads only the untouched start-of-round data, just the copy `ce` is changed.
export function calcEffects(
  companyResults: RoundResult,
  all: RoundResult[],
): CauseAndEffect {
  // a single player has nobody to compete with, nothing to calculate
  if (all.length <= 1) return companyResults;
  const ce: CauseAndEffect = { ...companyResults } as CauseAndEffect;
  const competitors = all.filter((r) => r.companyId != ce.companyId);

  ce.attr = marketAppeal(companyResults, competitors);
  ce.quality += ce.nDevelopers * DEFAULTS.Q_IMPROVEMENT;
  ce.churn = churnRate(companyResults, competitors);

  // base pool plus the customers the competition just lost
  const poolSize: number = DEFAULTS.POOL + churned(companyResults, competitors);

  // share of the pool = own weight / sum of all weights (weight = salespeople x appeal)
  const weight = (i: RoundResult): number =>
    i.nSalespeople *
    marketAppeal(
      i,
      all.filter((o) => i.companyId != o.companyId),
    );
  const share = div(ce.attr * ce.nSalespeople, sum(all.map(weight)), 0);

  // can't sign more customers than the salespeople can handle
  ce.newCustomers = floor(
    min(ce.nSalespeople * DEFAULTS.SALES_CAPA, poolSize * share),
  );

  // churn applies to the starting customers, same base as in churned()
  ce.customers =
    companyResults.customers -
    floor(companyResults.customers * ce.churn) +
    ce.newCustomers;

  ce.costOfService =
    DEFAULTS.CONST_EXPENSES + DEFAULTS.COST_CUSTOMER * ce.customers;
  ce.revenue = ce.customers * ce.price * DEFAULTS.MONTHS;
  ce.profit = ce.revenue - ce.costOfService;
  ce.capital += ce.profit;
  ce.valuation = ce.customers * ce.price * 12 * DEFAULTS.MULTIPLE;

  // the db columns are integers
  ce.capital = Math.trunc(ce.capital);
  ce.quality = Math.trunc(ce.quality);
  console.log(`EFFECTS: ${JSON.stringify(ce)}`);
  // ce.revenue = Math.trunc(ce.revenue);
  // ce.profit = Math.trunc(ce.profit);
  // ce.costOfService = Math.trunc(ce.costOfService);
  // ce.valuation = Math.trunc(ce.valuation);
  return ce;
}
