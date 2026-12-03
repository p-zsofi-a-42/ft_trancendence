FROM node:24.23-alpine3.24 AS base
WORKDIR /app
COPY package*.json ./
# Turns Docker secrets (files in /run/secrets) into environment variables, then runs CMD.
# `shared` is a named build context (docker-compose.yml points it at ./docker).
COPY --from=shared --chmod=755 secrets-entrypoint.sh /usr/local/bin/secrets-entrypoint.sh
ENTRYPOINT ["secrets-entrypoint.sh"]

FROM base AS dev
RUN npm ci
COPY . .
ENV HOST=0.0.0.0 PORT=8000
EXPOSE 8000
CMD ["npm", "run", "dev"]

# ?
FROM base AS build
RUN npm ci
COPY . .
RUN npm run build

FROM node:24.23-alpine3.24
WORKDIR /app
ENV NODE_ENV=production PORT=8000
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/.output ./.output
COPY --from=shared --chmod=755 secrets-entrypoint.sh /usr/local/bin/secrets-entrypoint.sh
ENTRYPOINT ["secrets-entrypoint.sh"]
USER node
EXPOSE 8000
CMD ["node", ".output/server/index.mjs"]
