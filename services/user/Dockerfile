FROM node:24-alpine AS base
WORKDIR /app
COPY package*.json ./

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

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=4000
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/.output ./.output
# Run as the unprivileged user; the avatar directory (a volume in docker-compose.yml) must be writable by it
RUN mkdir -p /data/avatars && chown node:node /data/avatars
USER node
EXPOSE 4000
CMD ["node", ".output/server/index.mjs"]
