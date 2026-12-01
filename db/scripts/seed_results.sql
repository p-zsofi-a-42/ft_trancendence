-- Test data for the results page: one finished game (code RESULT) with 3 players and 12 rounds.
-- Players are user ids 1 (admin), 2 (user01) and 3 (user02) from the user db.
-- Re-running replaces the previous RESULT game.
-- Run with:
--   docker exec -i transcendence-game-db-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < db/scripts/seed_results.sql

DELETE FROM round_results WHERE game_id IN (SELECT id FROM games WHERE id_code = 'RESULT');
DELETE FROM rounds WHERE game_id IN (SELECT id FROM games WHERE id_code = 'RESULT');
DELETE FROM companies WHERE game_id IN (SELECT id FROM games WHERE id_code = 'RESULT');
DELETE FROM games WHERE id_code = 'RESULT';

-- Ownership bases sum to 100. The per-round ownership shift below also sums to 0 across the three players.
WITH p (user_id, name, color, growth, quality_base, devs_base, sales_base, price_base, ownership_base) AS (
  VALUES
    (1, 'Alpha Corp', '#2662d9', 9000, 20, 2, 2, 1000, 40),
    (2, 'Beta Ltd', '#e23670', 6000, 25, 3, 1, 900, 33),
    (3, 'Gamma Inc', '#f5a623', 7000, 15, 1, 3, 1100, 27)
),
g AS (
  INSERT INTO games (id_code, n_players, n_rounds, current_round, seed_capital, creator_id, minutes_per_round, status)
  VALUES ('RESULT', 3, 12, 12, 100000, 1, 5, 'done')
  RETURNING id
),
c AS (
  INSERT INTO companies (game_id, user_id, name, color)
  SELECT g.id, p.user_id, p.name, p.color FROM g CROSS JOIN p
  RETURNING id, user_id, game_id
),
r AS (
  INSERT INTO rounds (game_id, index, ends_at, status)
  SELECT g.id, k, now() - make_interval(hours => 12 - k), 'done'
  FROM g CROSS JOIN generate_series(0, 11) AS k
  RETURNING id, index, game_id
)
INSERT INTO round_results (game_id, round_id, company_id, capital, customers, quality, n_developers, n_salespeople, price, ownership, locked, locked_at)
SELECT
  r.game_id,
  r.id,
  c.id,
  100000 + (r.index + 1) * p.growth + ((r.index * 7 + c.user_id * 3) % 5 - 2) * 4000,
  r.index * 2 + c.user_id * 3 + (r.index + c.user_id) % 3,
  p.quality_base + r.index * 2 + r.index % 3,
  p.devs_base + r.index / 4,
  p.sales_base + (r.index + c.user_id) % 3,
  p.price_base + (r.index * 37 + c.user_id * 50) % 200 - 100,
  p.ownership_base + CASE (r.index + c.user_id) % 3 WHEN 0 THEN 2 WHEN 1 THEN 0 ELSE -2 END,
  true,
  now()
FROM r
JOIN c ON c.game_id = r.game_id
JOIN p ON p.user_id = c.user_id;
