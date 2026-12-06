FROM oven/bun:1.3 AS bun
FROM node:24-bookworm-slim AS build
WORKDIR /src/frontend
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ .
COPY backend/app/chat/contact-rules.json backend/app/chat/contact-context.json backend/app/chat/domain-suffixes.json /src/backend/app/chat/
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_GOOGLE_MAPS_API_KEY
ENV NITRO_PRESET=node-server VITE_API_BASE_URL=/api/v1 VITE_USE_MOCK_API=false
RUN node node_modules/vite/bin/vite.js build && test -f .output/server/index.mjs

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NITRO_HOST=0.0.0.0 NITRO_PORT=3000
COPY --from=build --chown=node:node /src/frontend/.output ./
USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
