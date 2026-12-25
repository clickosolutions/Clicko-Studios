FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/server/security/governance-worker.cjs /app/server/security/governance.v1.sql ./server/security/
COPY --from=build /app/scripts/migrate-social.mjs ./scripts/migrate-social.mjs
COPY --from=build /app/server/integrations/migrations ./server/integrations/migrations
# Product evolution catalog, read from process.cwd()/docs/evolution by server/evolution.ts.
COPY --from=build /app/docs/evolution ./docs/evolution
RUN mkdir -p /app/.clicko-data && chown -R node:node /app/.clicko-data
VOLUME ["/app/.clicko-data"]
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
