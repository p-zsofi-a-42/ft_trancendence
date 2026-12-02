export const DEFAULTS = {
	CUSTOMERS: 0,
	QUALITY: 10,
	DEVS: 0,
	SALP: 0,
	SUPP: 0,
	PRICE: 1000,
	OWNERSHIP: 100,

	// Months per round
	MONTHS: 3,
	// number of new customers every round
	POOL: 25,
	// Sales capacity per salesperson per quarter
	SALES_CAPA: 8,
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
} as const;
