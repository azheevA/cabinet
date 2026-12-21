FROM oven/bun:1.3.14

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

# Prisma 7 reads DATABASE_URL_UNPOOLED from its CLI config during generation.
# This placeholder is build-only and is never persisted as a runtime environment variable.
# Keep bun.lock committed so dependency resolution is reproducible.
ARG DATABASE_URL_UNPOOLED="postgresql://cabinet:build-only@localhost:5432/buyer_cabinet?schema=public"
RUN bun run build

# Runtime database access is configured only when the container is started.
ENV DATABASE_URL=""
ENV NODE_ENV=production
EXPOSE 3000

CMD ["bun", "run", "start"]
