FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY web ./web
COPY eval ./eval
COPY db ./db

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV MOCK_LLM=true
COPY --from=builder /app ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server/index.mjs"]
