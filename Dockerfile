FROM node:24-slim AS web
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_OVERVIEW_HOME=0
RUN npm run build

FROM node:24-slim AS server
WORKDIR /server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/tsconfig.json server/tsconfig.build.json ./
COPY server/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/AindriuB/rig-ui" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production \
    PORT=8080 \
    STATIC_DIR=/app/dist \
    APP_VERSION=$VERSION
WORKDIR /app/server
COPY --from=server /server/package.json ./package.json
COPY --from=server /server/node_modules ./node_modules
COPY --from=server /server/dist ./dist
COPY --from=web /web/dist /app/dist
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
