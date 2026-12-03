import type {
  GameStandings,
  RoundResult,
  StandingsPoint,
} from "#shared/types/game";

// Keep in sync with services/game/core/params.ts
export const GAME_COSTS = { CONST_EXPENSES: 10_000, COST_EMPLOYEE: 15_000 };

export type StandingsCompany = GameStandings["companies"][number];

export type RankedCompany = {
  id: number;
  userId: number;
  label: string;
  playerName: string;
  color: string;
  rank: number;
  // rank in the previous round, undefined in the first round
  previousRank?: number;
  latest: StandingsPoint;
  previous?: StandingsPoint;
};

export type NewsTone = "neutral" | "success" | "warning" | "error";

export type NewsItem = {
  id: string;
  round: number;
  icon: string;
  tone: NewsTone;
  text: string;
};

export const formatMoney = (value: number): string =>
  `${Math.round(value).toLocaleString("en-US")}€`;

export const formatSigned = (value: number): string =>
  `${value > 0 ? "+" : ""}${Math.round(value).toLocaleString("en-US")}`;

export const companyLabel = (c: StandingsCompany): string =>
  c.name || c.player.name;

// What the decisions of a round cost when it closes
export function plannedSpending(r: RoundResult): number {
  return (
    GAME_COSTS.CONST_EXPENSES +
    r.marketing +
    (r.nDevelopers + r.nSalespeople + r.nSupport) * GAME_COSTS.COST_EMPLOYEE
  );
}

const pointAt = (c: StandingsCompany, index: number) =>
  c.history.find((p) => p.roundIndex === index);

const byStanding = (a: StandingsPoint, b: StandingsPoint) =>
  b.valuation - a.valuation || b.capital - a.capital;

// Ranks the companies by valuation (ties by capital) at the given round index
function rankAt(
  companies: StandingsCompany[],
  index: number,
): Map<number, number> {
  const ranked = companies
    .map((c) => ({ id: c.id, point: pointAt(c, index) }))
    .filter((e): e is { id: number; point: StandingsPoint } => !!e.point)
    .sort((a, b) => byStanding(a.point, b.point));
  return new Map(ranked.map((e, i) => [e.id, i + 1]));
}

export const latestRoundIndex = (s: GameStandings): number =>
  Math.max(
    0,
    ...s.companies.flatMap((c) => c.history.map((p) => p.roundIndex)),
  );

export function rankStandings(s: GameStandings): RankedCompany[] {
  const last = latestRoundIndex(s);
  const ranks = rankAt(s.companies, last);
  const previousRanks = last > 0 ? rankAt(s.companies, last - 1) : undefined;

  return s.companies
    .filter((c) => pointAt(c, last))
    .map((c) => ({
      id: c.id,
      userId: c.userId,
      label: companyLabel(c),
      playerName: c.player.name,
      color: c.color,
      rank: ranks.get(c.id)!,
      previousRank: previousRanks?.get(c.id),
      latest: pointAt(c, last)!,
      previous: pointAt(c, last - 1),
    }))
    .sort((a, b) => a.rank - b.rank);
}

const NEWS_LIMIT = 30;

/*
 * Builds the news feed from the standings history, newest first. It is derived (not stored),
 * so it is identical after a reload. Index k of the history is the outcome of round k - 1.
 * Hints are only about the player's own company and only for the latest round.
 */
export function deriveNews(s: GameStandings, myCompanyId?: number): NewsItem[] {
  const items: NewsItem[] = [];
  const last = latestRoundIndex(s);

  for (let k = 1; k <= last; k++) {
    const round = k;
    const ranksNow = rankAt(s.companies, k);
    const ranksBefore = rankAt(s.companies, k - 1);
    const leader = [...ranksNow.entries()].find(([, r]) => r === 1)?.[0];
    const leaderCompany = s.companies.find((c) => c.id === leader);
    const leaderPoint = leaderCompany && pointAt(leaderCompany, k);

    if (leaderCompany && leaderPoint) {
      items.push({
        id: `r${k}-summary`,
        round,
        icon: "i-myOwn-flag",
        tone: "neutral",
        text: `Round ${round} is over. ${companyLabel(leaderCompany)} leads with a valuation of ${formatMoney(leaderPoint.valuation)}.`,
      });
    }

    for (const c of s.companies) {
      const now = pointAt(c, k);
      const before = pointAt(c, k - 1);
      if (!now || !before) continue;
      const name = companyLabel(c);
      const gained = now.customers - before.customers;

      if (
        before.customers > 0 &&
        gained >= Math.max(5, before.customers * 0.25)
      ) {
        items.push({
          id: `r${k}-${c.id}-grow`,
          round,
          icon: "i-myOwn-trending-up",
          tone: "success",
          text: `${name} won ${gained} customers and now serves ${now.customers}.`,
        });
      } else if (gained <= -Math.max(5, before.customers * 0.25)) {
        items.push({
          id: `r${k}-${c.id}-loss`,
          round,
          icon: "i-myOwn-trending-down",
          tone: "error",
          text: `${name} lost ${-gained} customers.`,
        });
      }

      if (now.price < before.price) {
        items.push({
          id: `r${k}-${c.id}-cut`,
          round,
          icon: "i-myOwn-tag",
          tone: "warning",
          text: `${name} cut its price from ${formatMoney(before.price)} to ${formatMoney(now.price)}.`,
        });
      } else if (now.price > before.price) {
        items.push({
          id: `r${k}-${c.id}-raise`,
          round,
          icon: "i-myOwn-tag",
          tone: "neutral",
          text: `${name} raised its price to ${formatMoney(now.price)}.`,
        });
      }

      const rankNow = ranksNow.get(c.id);
      const rankBefore = ranksBefore.get(c.id);
      if (
        rankNow !== undefined &&
        rankBefore !== undefined &&
        rankNow < rankBefore
      ) {
        const overtaken = [...ranksBefore.entries()]
          .filter(
            ([id, r]) => r < rankBefore && (ranksNow.get(id) ?? 0) > rankNow,
          )
          .map(([id]) => s.companies.find((o) => o.id === id))
          .filter((o): o is StandingsCompany => !!o);
        if (overtaken.length) {
          items.push({
            id: `r${k}-${c.id}-overtake`,
            round,
            icon: "i-myOwn-arrow-up-right",
            tone: c.id === myCompanyId ? "success" : "neutral",
            text: `${name} overtook ${overtaken.map(companyLabel).join(" and ")}.`,
          });
        }
      }
    }
  }

  const hints = ownHints(s, myCompanyId, last);
  // Newest rounds first; the sort is stable so the order inside a round is kept
  return [...hints, ...items.sort((a, b) => b.round - a.round)].slice(
    0,
    NEWS_LIMIT,
  );
}

function ownHints(
  s: GameStandings,
  myCompanyId: number | undefined,
  last: number,
): NewsItem[] {
  const me = s.companies.find((c) => c.id === myCompanyId);
  const now = me && pointAt(me, last);
  if (!me || !now) return [];

  const hints: NewsItem[] = [];
  const hint = (key: string, icon: string, tone: NewsTone, text: string) =>
    hints.push({
      id: `hint-${last}-${key}`,
      round: last + 1,
      icon,
      tone,
      text,
    });
  const rivals = s.companies
    .filter((c) => c.id !== me.id)
    .map((c) => pointAt(c, last))
    .filter((p): p is StandingsPoint => !!p);

  if (last === 0)
    hint(
      "start",
      "i-myOwn-lightbulb",
      "neutral",
      "Hire people, set your price and save your decisions before the timer runs out.",
    );
  if (now.capital < s.seedCapital * 0.2)
    hint(
      "cash",
      "i-myOwn-triangle-exclamation-point",
      "warning",
      "Your capital is running low. Every employee costs money each round.",
    );
  if (rivals.length) {
    const avg = (f: (p: StandingsPoint) => number) =>
      rivals.reduce((sum, p) => sum + f(p), 0) / rivals.length;
    if (now.quality < avg((p) => p.quality) * 0.9)
      hint(
        "quality",
        "i-myOwn-lightbulb",
        "neutral",
        "Your product quality is below the market average. Developers improve it.",
      );
    if (now.price > avg((p) => p.price) * 1.2)
      hint(
        "price",
        "i-myOwn-lightbulb",
        "neutral",
        "You are priced well above your rivals. Customers may prefer a cheaper offer.",
      );
  }
  return hints;
}
