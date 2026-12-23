FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl libstdc++6 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV CHECKPOINT_DISABLE=1

FROM base AS builder
RUN apt-get update && apt-get install -y --no-install-recommends g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4210
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build/solver ./build/solver
COPY --from=builder /app/dist ./dist
COPY backend ./backend
COPY prisma ./prisma
COPY src ./src
COPY examples/colleges ./examples/colleges
COPY package.json *.ts ./
USER node
EXPOSE 4210
HEALTHCHECK --interval=10s --timeout=5s --start-period=70s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--experimental-strip-types", "server.ts"]
