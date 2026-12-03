FROM node:24.23-alpine3.24 AS base
WORKDIR /app
COPY package*.json ./
# Turns Docker secrets (files in /run/secrets) into environment variables, then runs CMD.
# `shared` is a named build context (docker-compose.yml points it at ./docker).
COPY --from=shared --chmod=755 secrets-entrypoint.sh /usr/local/bin/secrets-entrypoint.sh
ENTRYPOINT ["secrets-entrypoint.sh"]

# Testing stage
FROM base AS tester
RUN npm ci
COPY . .
CMD ["npm", "run", "test"]

# Dev stage: source is bind-mounted in docker-compose.yml, so `npm run dev`
# picks up file changes and hot-reloads without rebuilding the image.
FROM base AS dev
RUN npm ci && chown -R node:node /app/node_modules
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM base AS build
RUN npm ci
COPY . .
RUN npm run build

FROM node:24.23-alpine3.24 AS production
WORKDIR /app
COPY --from=build /app/.output ./.output
COPY --from=shared --chmod=755 secrets-entrypoint.sh /usr/local/bin/secrets-entrypoint.sh
ENTRYPOINT ["secrets-entrypoint.sh"]
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
