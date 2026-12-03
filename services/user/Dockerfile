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
ENV HOST=0.0.0.0
EXPOSE 4000
CMD ["npm", "run", "dev"]

FROM base AS build
RUN npm ci
COPY . .
RUN npm run build

FROM node:24.23-alpine3.24
WORKDIR /app
ENV NODE_ENV=production PORT=4000
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/.output ./.output
COPY --from=shared --chmod=755 secrets-entrypoint.sh /usr/local/bin/secrets-entrypoint.sh
ENTRYPOINT ["secrets-entrypoint.sh"]
# Run as the unprivileged user; the avatar directory (a volume in docker-compose.yml) must be writable by it
RUN mkdir -p /data/avatars && chown node:node /data/avatars
USER node
EXPOSE 4000
CMD ["node", ".output/server/index.mjs"]
