import type { RoundResult } from "@utils/db";
import { mean, max } from "mathjs";

// number of new customers every round
const POOL = 25;
// Sales capacity per salesperson per quarter
const SALES_CAPA = 8;
const BASE_CHURN = 0.1;
// Cost per employee and quarter	15,000
// Constant expenses per quarter	10,000
// Cost per customer and quarter	300
// Quality loss per quarter	2.00
// Quality improvement per developer and quarter	2.00
// Highest possible quality	100.00
// Developer efficiency loss per step	5.0%
// Customers per efficiency step	10
// Developers per efficiency step	2

export const GAME = {
  competitors: (results: RoundResult[], player: RoundResult): RoundResult[] =>
    results.filter((r) => r.companyId != player.companyId),
  avgQ: (competitors: RoundResult[]): number =>
    mean(competitors.map((c: RoundResult) => c.quality)),
  avgP: (competitors: RoundResult[]): number =>
    mean(competitors.map((c: RoundResult) => c.price)),
  // TODO: add weights
  attr: (avgQ: number, avgP: number, player: RoundResult) =>
    (player.quality / avgQ) * (avgP / player.price),
  // TODO: add price shock
  // priceLevel: ( ) => max(.9, .9 * , ),
  churn: (attr: number): number => max(BASE_CHURN * (1 / attr)),
  pool: (competitorsChurn: number): number => POOL + competitorsChurn,

  // TODO:
  // productivity: ,
  // newCustomers: (pool: number, attr: number, salesp: number) => ;

  // Months per round
  MONTHS: 3,
  // number of new customers every round
  POOL: 25,
  // Sales capacity per salesperson per quarter
  SALES_CAPA: 8,
  SUPP_CAPA: 10,
  BASE_CHURN: 0.1,
  // Cost per employee and quarter	15,000
  COST_EMPLOYEE: 15_000,
  // Cost per customer and quarter	300
  COST_CUSTOMER: 300,
  // Constant expenses per quarter	10,000
  CONST_EXPENSES: 10_000,
  // Quality loss per quarter	2.00 ???
  // Quality improvement per developer and quarter	2.00
  Q_IMPROVEMENT: 2.0,
  // Developer efficiency loss per step	5.0%
  // Customers per efficiency step	10
  // Developers per efficiency step	2
  // Valuation multiple
  MULTIPLE: 5,
  PRICE_LEVEL_MULTIPLE: 2.5,
  // Excess over the threshold that causes the full loss (0.2 = 20% above). Smaller = harder cliff.
  PRICE_SHOCK_RAMP: 0.2,
} as const;

export const decisionFields = [
  "nDevelopers",
  "nSalespeople",
  "price",
  "locked",
];
