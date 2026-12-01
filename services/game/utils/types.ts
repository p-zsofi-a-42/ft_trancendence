import { games, companies, rounds, roundResults } from "@utils/db";

export type Game = typeof games.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Round = typeof rounds.$inferSelect;
export type RoundResult = typeof roundResults.$inferSelect;
