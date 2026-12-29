# Production multi-stage Dockerfile (single-port Node.js + Vue 3 SPA)
FROM node:22-alpine AS builder
WORKDIR /app

# Install backend dependencies
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server ci

# Install frontend dependencies
COPY web/package.json web/package-lock.json ./web/
RUN npm --prefix web ci

# Copy source and build both server (typecheck) & web (Vite production bundle)
COPY package.json ./
COPY server ./server
COPY web ./web
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001

COPY package.json ./
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server ci --omit=dev

COPY --from=builder /app/server/migrations ./server/migrations
COPY --from=builder /app/server/src ./server/src
COPY --from=builder /app/server/tsconfig.json ./server/tsconfig.json
COPY --from=builder /app/web/dist ./web/dist

# tsx needed at runtime to execute TypeScript entrypoints directly
RUN npm --prefix server install --no-save tsx

RUN mkdir -p /app/data/pglite /app/data/photos
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/v1/health || exit 1

CMD ["npm", "start"]
