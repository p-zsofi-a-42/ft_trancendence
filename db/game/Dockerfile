FROM postgres:16.16

COPY game/games.sql /docker-entrypoint-initdb.d/01-games.sql
COPY game/companies.sql /docker-entrypoint-initdb.d/02-companies.sql
COPY game/rounds.sql /docker-entrypoint-initdb.d/03-rounds.sql
COPY game/round_results.sql /docker-entrypoint-initdb.d/04-round-results.sql