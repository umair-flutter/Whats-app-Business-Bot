FROM node:22-alpine AS build
WORKDIR /app/bot
COPY bot/package*.json ./
RUN npm ci
COPY bot/tsconfig.json ./
COPY bot/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app/bot
ENV NODE_ENV=production
COPY --from=build /app/bot/node_modules ./node_modules
COPY --from=build /app/bot/dist ./dist
COPY bot/package.json ./
COPY db /app/db
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4000/health || exit 1
# Apply the (idempotent) schema, then start.
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/server.js"]
