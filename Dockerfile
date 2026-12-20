FROM oven/bun:1.3.14

WORKDIR /app

COPY package.json ./
RUN bun install

COPY . .

# Prisma Client generation needs a syntactically valid URL, but no DB connection.
ENV DATABASE_URL="postgresql://cabinet:build-only@localhost:5432/buyer_cabinet?schema=public"
RUN bun run build

# Do not bake the build-only URL into the runtime image.
ENV DATABASE_URL=""
ENV NODE_ENV=production
EXPOSE 3000

CMD ["bun", "run", "start"]
